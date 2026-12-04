from flask import Flask, request, jsonify
from flask_cors import CORS
from flask_migrate import Migrate
from werkzeug.security import generate_password_hash, check_password_hash

import re
from email_validator import validate_email, EmailNotValidError, caching_resolver

dns_resolver = caching_resolver(timeout=2)
USERNAME_REGEX = re.compile(r"^[a-zA-Z0-9_.]{3,30}$")

from models import db, User, Solve, MarkedEvent

import os
from dotenv import load_dotenv
from google import genai

load_dotenv()
gemini_api_key = os.getenv("GEMINI_API_KEY")
gemini_client = genai.Client(api_key=gemini_api_key) if gemini_api_key else None

app = Flask(__name__)
CORS(app)

# Configurazione SQLite come nelle slide della prof (Slide 5 e 6)
db_url = os.getenv("DATABASE_URL", "sqlite:///app.db")
if db_url.startswith("postgres://"):
    db_url = db_url.replace("postgres://", "postgresql://", 1)
app.config["SQLALCHEMY_DATABASE_URI"] = db_url
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

db.init_app(app)
migrate = Migrate(app, db)


# --- ROTTA DI CONTROLLO ---
@app.route("/api/status", methods=["GET"])
def status():
    return jsonify({"status": "online", "message": "CubeFlow Backend Ready"})


# --- AUTENTICAZIONE (Register & Login) ---
@app.route("/api/register", methods=["POST"])
def register():
    data = request.get_json() or {}
    username = data.get("username", "").strip()
    email = data.get("email", "").strip()
    password = data.get("password", "")

    if not username or not email or not password:
        return jsonify({"error": "All fields are required"}), 400

    if not USERNAME_REGEX.match(username):
        return jsonify({
            "error": "Username must be 3-30 characters and contain only letters, numbers, underscores (_), and dots (.)"
        }), 400

    try:
        email_info = validate_email(
            email,
            check_deliverability=True,
            dns_resolver=dns_resolver
        )
        email = email_info.normalized
    except EmailNotValidError as e:
        return jsonify({"error": f"Invalid email: {str(e)}"}), 400

    existing = db.session.scalar(
        db.select(User).where((User.username == username) | (User.email == email))
    )
    if existing:
        return jsonify({"error": "Username or email already exists"}), 409

    user = User(
        username=username,
        email=email,
        password_hash=generate_password_hash(password),
    )
    db.session.add(user)
    db.session.commit()

    return jsonify({"message": "User registered", "user": user.to_dict()}), 201


@app.route("/api/login", methods=["POST"])
def login():
    data = request.get_json() or {}
    username = data.get("username", "").strip()
    password = data.get("password", "")

    user = db.session.scalar(db.select(User).where(User.username == username))
    if not user or not check_password_hash(user.password_hash, password):
        return jsonify({"error": "Invalid credentials"}), 401

    return jsonify({"message": "Login successful", "user": user.to_dict()}), 200


# --- OPERAZIONI CRUD SUI TEMPI (Slide 2: add, get, scalars, delete, commit) ---

# CREATE: Salva un nuovo tempo
@app.route("/api/solves", methods=["POST"])
def create_solve():
    data = request.get_json() or {}
    user_id = data.get("user_id")
    time_ms = data.get("time_ms")
    scramble = data.get("scramble", "Free Timer")
    penalty = data.get("penalty", "OK")

    if user_id is None or time_ms is None:
        return jsonify({"error": "user_id and time_ms are required"}), 400

    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found"}), 404

    solve = Solve(
        user_id=user.id,
        time_ms=int(time_ms),
        scramble=scramble,
        penalty=penalty,
    )
    db.session.add(solve)
    db.session.commit()

    return jsonify(solve.to_dict()), 201


# READ: Leggi tutti i tempi di un utente (dal più recente)
@app.route("/api/users/<int:user_id>/solves", methods=["GET"])
def get_user_solves(user_id):
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found"}), 404

    query = db.select(Solve).where(Solve.user_id == user_id).order_by(Solve.id.desc())
    solves = db.session.scalars(query).all()
    return jsonify([s.to_dict() for s in solves]), 200


# UPDATE: Aggiorna la penalità ("OK", "+2", "DNF") di un tempo
@app.route("/api/solves/<int:solve_id>", methods=["PATCH"])
def update_solve(solve_id):
    solve = db.session.get(Solve, solve_id)
    if not solve:
        return jsonify({"error": "Solve not found"}), 404

    data = request.get_json() or {}
    penalty = data.get("penalty")
    if penalty not in ("OK", "+2", "DNF"):
        return jsonify({"error": "Invalid penalty (use OK, +2, or DNF)"}), 400

    solve.penalty = penalty
    db.session.commit()
    return jsonify(solve.to_dict()), 200


# DELETE: Elimina un singolo tempo
@app.route("/api/solves/<int:solve_id>", methods=["DELETE"])
def delete_solve(solve_id):
    solve = db.session.get(Solve, solve_id)
    if not solve:
        return jsonify({"error": "Solve not found"}), 404

    db.session.delete(solve)
    db.session.commit()
    return jsonify({"message": "Solve deleted"}), 200

# DELETE ACCOUNT: Elimina l'utente e a cascata tutti i suoi tempi
@app.route("/api/users/<int:user_id>", methods=["DELETE"])
def delete_user(user_id):
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found"}), 404

    db.session.delete(user)
    db.session.commit()
    return jsonify({"message": "Account and all associated solves deleted"}), 200


# --- AI COACH ENDPOINT (Bilingual EN/IT + Real DB Stats + Optional Gemini API) ---
@app.route("/api/coach", methods=["POST"])
def ai_coach():
    data = request.get_json() or {}
    lang = data.get("lang", "en")  # "en" o "it"
    action = data.get("action", "chat")  # "welcome" | "faq_app" | "faq_resources" | "stats" | "chat"
    message = data.get("message", "").strip()
    user_id = data.get("user_id")

    # 1. Recupera statistiche reali dell'utente dal database SQLite (se loggato)
    stats_summary_en = "You are not logged in yet, so I cannot read your saved solves. Sign in to track and analyze your progress!"
    stats_summary_it = "Non hai ancora effettuato l'accesso, quindi non posso leggere i tuoi tempi salvati. Accedi per tracciare e analizzare i tuoi progressi!"

    if user_id:
        user = db.session.get(User, user_id)
        if user:
            solves = db.session.scalars(
                db.select(Solve).where(Solve.user_id == user_id).order_by(Solve.id.desc())
            ).all()

            valid_times = []
            plus2_count = 0
            dnf_count = 0
            for s in solves:
                if s.penalty == "DNF":
                    dnf_count += 1
                elif s.penalty == "+2":
                    plus2_count += 1
                    valid_times.append((s.time_ms + 2000) / 1000.0)
                else:
                    valid_times.append(s.time_ms / 1000.0)

            if valid_times:
                best = min(valid_times)
                avg = sum(valid_times) / len(valid_times)
                stats_summary_en = (
                    f"📊 Real DB Stats for {user.username}:\n"
                    f"• Total recorded solves: {len(solves)} (Valid: {len(valid_times)}, +2: {plus2_count}, DNF: {dnf_count})\n"
                    f"• Personal Best (PB): {best:.2f}s\n"
                    f"• Overall Average: {avg:.2f}s\n\n"
                    f"💡 Coach Tip: " + (
                        "Focus on turning accuracy to avoid +2 penalties!" if plus2_count > 0
                        else "Great clean solves! Try drilling F2L lookahead to drop your average even further."
                    )
                )
                stats_summary_it = (
                    f"📊 Statistiche reali dal DB per {user.username}:\n"
                    f"• Risoluzioni totali salvate: {len(solves)} (Valide: {len(valid_times)}, +2: {plus2_count}, DNF: {dnf_count})\n"
                    f"• Record Personale (PB): {best:.2f}s\n"
                    f"• Media complessiva: {avg:.2f}s\n\n"
                    f"💡 Consiglio del Coach: " + (
                        "Concentrati sulla precisione dei movimenti finali per evitare penalità +2!" if plus2_count > 0
                        else "Ottima pulizia nelle risoluzioni! Allenati sul lookahead dell'F2L per abbassare ancora la media."
                    )
                )
            else:
                stats_summary_en = f"Hi {user.username}! You have {len(solves)} solves in the database, but no valid completed times yet. Complete a solve on the Timer page!"
                stats_summary_it = f"Ciao {user.username}! Hai {len(solves)} risoluzioni nel database, ma nessun tempo valido completato. Completa una solve nella pagina Timer!"

    # 2. Risposte strutturate per lingua e pulsanti rapidi
    responses = {
        "en": {
            "welcome": (
                "Hi! 👋 I'm your CubeFlow AI Coach.\n"
                "I can explain how this web app works, point you to the best speedcubing resources, or analyze your saved solves.\n\n"
                "Choose your language or pick a topic below!"
            ),
            "faq_app": (
                "🧭 **How CubeFlow Works:**\n" +
            "**1. Timer**: Hold SPACEBAR (or touch the timer) until it turns green, then release. Choose between Auto Scramble, Manual/3D Cube Input, or Free Timer. Toggle 'Practice mode' to test without saving.\n"
            "**2. Stats**: Sign in to save solves in SQLite, view your progression chart, and apply +2 or DNF penalties.\n"
            "You can view stats without logging in, but your data won't be saved on the server.\n"
            "**3. Events & Links**: Browse upcoming global or Italian competitions and mark the ones you like."
            ),
            "faq_resources": (
                "📚 **Where to Find Speedcubing Resources**:\n"
            "Open the 'Events & Links' tab in the top bar to access our curated Resource Hub:\n"
            "**• World Cube Association & Cubing Italy**: official rules and local competitions.\n"
            "**• J Perm Alg Trainer & SpeedCubeDB**: CFOP algorithms (F2L, OLL, PLL) and fingertricks.\n"
            "**• CubeSkills**: video tutorials by world champion Feliks Zemdegs.\n"
            "**• csTimer**: professional web-based timer with advanced scrambles and session tools.\n"
            "**• WCA Live & WCA YouTube:** real-time competition results, World Championship livestreams, and official finals.\n\n"
            "🧊 **Level up your Discord server with CubeFlow Bot!**\n"
            "Link your account and get instant shoutouts every time you beat a PB and live alerts on your marked WCA competitions. Invite it now and let the records roll! 🏆\n"
            "Link on the Events & Links section."
            ),
            "stats": stats_summary_en,
        },
        "it": {
            "welcome": (
                "Ciao! 👋 Sono il tuo CubeFlow AI Coach.\n"
                "Posso spiegarti come funziona questa web app, indicarti le migliori risorse per lo speedcubing oppure analizzare i tuoi tempi salvati.\n\n"
                "Scegli la lingua o seleziona un argomento qui sotto!"
            ),
            "faq_app": (
                "🧭 **Come funziona CubeFlow**:\n"
            "**1. Timer**: Tieni premuta la BARRA SPAZIATRICE (o tocca il timer) finché diventa verde, poi rilascia. Puoi usare lo Scramble automatico, l'inserimento manuale/Cubo 3D o il Timer libero. Attiva 'Practice mode' per provare senza salvare.\n"
            "**2. Stats**: Accedi per salvare i tempi nel database SQLite, vedere il grafico dei progressi e gestire penalità +2 o DNF.\n"
            "Puoi visualizzare le statistiche anche senza fare il login ma attenzione: i tuoi dati non verranno salvati sul server.\n"
            "**3. Events & Links**: Scopri le prossime gare mondiali o italiane e segna quelle che ti interessano."
            ),
            "faq_resources": (
                "📚 **Dove trovare le risorse per imparare**:\n"
            "Apri la scheda 'Events & Links' nella barra in alto per accedere al Resource Hub:\n"
            "**• World Cube Association & Cubing Italy**: regolamenti ufficiali e gare in Italia/nel mondo.\n"
            "**• J Perm Alg Trainer & SpeedCubeDB**: algoritmi CFOP (F2L, OLL, PLL) e fingertricks.\n"
            "**• CubeSkills**: video tutorial strutturati dal campione del mondo Feliks Zemdegs.\n"
            "**• csTimer**: timer professionale online con scramble avanzati e strumenti di sessione.\n"
            "**• WCA Live & WCA YouTube:** risultati delle gare in tempo reale, dirette dei mondiali e finali ufficiali.\n\n"
            "🧊 **Porta il tuo server Discord al livello successivo con CubeFlow Bot!**\n"
            "Collega il tuo account e ricevi subito messaggi ogni volta che batti un record e avvisi sulle tue gare WCA salvate. Invitalo ora e sfida i tuoi amici! 🏆\n"
            "Link nella sezione Events & Links."
            ),
            "stats": stats_summary_it,
        }
    }

    lang_pack = responses.get(lang, responses["en"])

    if action in lang_pack:
        return jsonify({"reply": lang_pack[action]}), 200

    # 3. Risposta a domande libere: usa Google Gemini API se configurata, altrimenti fallback locale
    if gemini_client and message:
        try:
            lang_instruction = "Rispondi in italiano." if lang == "it" else "Reply in English."
            stats_context = stats_summary_it if lang == "it" else stats_summary_en
            prompt = (
                f"You are CubeFlow AI Coach, a friendly, concise speedcubing assistant inside a Rubik's Cube web app. "
                f"{lang_instruction} Keep your answer practical, clear, and under 150 words.\n"
                f"User's current database stats context:\n{stats_context}\n\n"
                f"User message: {message}"
            )
            response = gemini_client.models.generate_content(
                model="gemini-3.5-flash-lite",
                contents=prompt,
            )
            if response and response.text:
                return jsonify({"reply": response.text.strip()}), 200
        except Exception as e:
            print("Gemini API fallback triggered:", e)

    # Fallback locale se non c'è la chiave API o sei offline
    msg_lower = message.lower()
    if any(k in msg_lower for k in ["stat", "time", "temp", "media", "average", "pb", "record", "come sto"]):
        reply = stats_summary_it if lang == "it" else stats_summary_en
    elif any(k in msg_lower for k in ["app", "timer", "come funziona", "how", "3d", "scramble", "help"]):
        reply = lang_pack["faq_app"]
    elif any(k in msg_lower for k in ["risors", "resource", "link", "imparare", "learn", "wca", "algoritm", "cfop"]):
        reply = lang_pack["faq_resources"]
    else:
        reply = (
            "Ottima domanda! Usa i pulsanti rapidi qui sopra per esplorare come funziona l'app, trovare risorse ufficiali o analizzare i tuoi tempi salvati dal database."
            if lang == "it" else
            "Great question! Use the quick buttons above to explore how the app works, find official speedcubing resources, or analyze your saved database stats."
        )

    return jsonify({"reply": reply}), 200

# --- GARE WCA MARKED (Sincronizzazione DB) ---
@app.route("/api/users/<int:user_id>/marked", methods=["GET"])
def get_marked_events(user_id):
    items = db.session.scalars(
        db.select(MarkedEvent).where(MarkedEvent.user_id == user_id)
    ).all()
    return jsonify([
        {"comp_id": m.comp_id, "comp_name": m.comp_name, "start_date": m.start_date}
        for m in items
    ]), 200


@app.route("/api/users/<int:user_id>/marked", methods=["POST"])
def toggle_marked_event(user_id):
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found"}), 404

    data = request.get_json() or {}
    comp_id = data.get("comp_id")
    comp_name = data.get("comp_name", comp_id)
    start_date = data.get("start_date", "")

    existing = db.session.scalar(
        db.select(MarkedEvent).where(
            MarkedEvent.user_id == user_id,
            MarkedEvent.comp_id == comp_id
        )
    )
    if existing:
        db.session.delete(existing)
        db.session.commit()
        return jsonify({"marked": False}), 200

    new_mark = MarkedEvent(
        user_id=user_id,
        comp_id=comp_id,
        comp_name=comp_name,
        start_date=start_date
    )
    db.session.add(new_mark)
    db.session.commit()
    return jsonify({"marked": True}), 201


if __name__ == "__main__":
    app.run(debug=True, port=5000)