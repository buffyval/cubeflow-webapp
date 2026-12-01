import os
import sqlite3
import urllib.request
import json
from pathlib import Path
import discord
from discord import app_commands
from discord.ext import tasks
from dotenv import load_dotenv

# Load DISCORD_BOT_TOKEN from .env in root, discord_bot/ or backend/.env
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR / "discord_bot" / ".env")
load_dotenv(BASE_DIR / "discord" / ".env")
load_dotenv(BASE_DIR / "backend" / ".env")

TOKEN = os.getenv("DISCORD_BOT_TOKEN")
APP_DB_PATH = BASE_DIR / "backend" / "instance" / "app.db"
BOT_STATE_DB_PATH = Path(__file__).resolve().parent / "bot_state.db"

WELCOME_INSTRUCTIONS = (
    "👋 **Thanks for adding CubeFlow Bot!**\n"
    "Here is how to link your account and receive automatic notifications in this channel:\n\n"
    "1️⃣ **Link a CubeFlow user:** Type `/user <username>` (e.g., `/user user1234`). You can link multiple accounts to the same channel!\n"
    "2️⃣ **Personal Bests (PBs):** Whenever a linked user beats their record on the website, I'll drop a celebration message right here!\n"
    "3️⃣ **Marked WCA Events:** If a WCA competition you saved with `*Marked*` gets cancelled or removed, you will immediately receive an alert here."
)


# --- BOT INTERNAL DATABASE (separated from app.db) ---
def init_bot_db():
    conn = sqlite3.connect(BOT_STATE_DB_PATH)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS channel_subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            channel_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            username TEXT NOT NULL,
            UNIQUE(channel_id, user_id)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS user_pb_tracker (
            user_id INTEGER NOT NULL,
            cube_type TEXT NOT NULL,
            best_ms INTEGER,
            PRIMARY KEY (user_id, cube_type)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS notified_marked_events (
            user_id INTEGER NOT NULL,
            comp_id TEXT NOT NULL,
            PRIMARY KEY (user_id, comp_id)
        )
    """)
    conn.commit()
    conn.close()


def get_user_bests_by_cube(app_conn, user_id):
    cur = app_conn.cursor()
    cur.execute("SELECT time_ms, penalty, scramble FROM solves WHERE user_id = ? AND penalty != 'DNF'", (user_id,))
    rows = cur.fetchall()
    bests = {"2x2": None, "3x3": None, "4x4": None}

    for time_ms, penalty, scramble in rows:
        scramble_str = scramble or ""
        if scramble_str.startswith("[2x2]"):
            cube = "2x2"
        elif scramble_str.startswith("[4x4]"):
            cube = "4x4"
        else:
            cube = "3x3"

        eff_ms = time_ms + (2000 if penalty == "+2" else 0)
        if bests[cube] is None or eff_ms < bests[cube]:
            bests[cube] = eff_ms

    return bests


def fetch_wca_comp_status(comp_id):
    """Check via the public WCA API if a competition is still active."""
    url = f"https://www.worldcubeassociation.org/api/v0/competitions/{comp_id}"
    req = urllib.request.Request(url, headers={"User-Agent": "CubeFlow-DiscordBot/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            if resp.status == 200:
                data = json.loads(resp.read().decode("utf-8"))
                if data.get("cancelled_at"):
                    return "cancelled"
                return "active"
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return "deleted"
    except Exception:
        pass
    return "unknown"


# --- DISCORD BOT CONFIGURATION ---
class CubeFlowBot(discord.Client):
    def __init__(self):
        intents = discord.Intents.default()
        intents.message_content = True
        super().__init__(intents=intents)
        self.tree = app_commands.CommandTree(self)

    async def setup_hook(self):
        await self.tree.sync()
        check_updates_loop.start()


bot = CubeFlowBot()


@bot.event
async def on_ready():
    print(f"✅ Discord Bot connected as {bot.user}!")


@bot.event
async def on_guild_join(guild: discord.Guild):
    target_channel = discord.utils.get(guild.text_channels, name="cubeflow")
    if target_channel is None and guild.system_channel and guild.system_channel.permissions_for(guild.me).send_messages:
        target_channel = guild.system_channel
    if target_channel is None:
        for ch in guild.text_channels:
            if ch.permissions_for(guild.me).send_messages:
                target_channel = ch
                break

    if target_channel:
        await target_channel.send(WELCOME_INSTRUCTIONS)


@bot.event
async def on_guild_channel_create(channel: discord.abc.GuildChannel):
    if isinstance(channel, discord.TextChannel) and channel.permissions_for(channel.guild.me).send_messages:
        await channel.send(WELCOME_INSTRUCTIONS)


# Slash command: /user <username>
@bot.tree.command(name="user", description="Link a CubeFlow account to this channel to receive notifications")
@app_commands.describe(username="Your registered username on CubeFlow (e.g., user1234)")
async def subscribe_user(interaction: discord.Interaction, username: str):
    if not APP_DB_PATH.exists():
        await interaction.response.send_message(
            "⚠️ Database not found. Please start the web app and register a user first!",
            ephemeral=True
        )
        return

    app_conn = sqlite3.connect(APP_DB_PATH)
    app_cur = app_conn.cursor()
    app_cur.execute("SELECT id, username FROM users WHERE username = ?", (username.strip(),))
    row = app_cur.fetchone()

    if not row:
        app_conn.close()
        await interaction.response.send_message(
            f"❌ No user found on CubeFlow with username **{username}**.",
            ephemeral=True
        )
        return

    user_id, exact_username = row
    current_bests = get_user_bests_by_cube(app_conn, user_id)
    app_conn.close()

    bot_conn = sqlite3.connect(BOT_STATE_DB_PATH)
    bot_cur = bot_conn.cursor()
    bot_cur.execute(
        "INSERT OR IGNORE INTO channel_subscriptions (channel_id, user_id, username) VALUES (?, ?, ?)",
        (interaction.channel_id, user_id, exact_username)
    )
    for cube_type, best_val in current_bests.items():
        bot_cur.execute(
            "INSERT OR REPLACE INTO user_pb_tracker (user_id, cube_type, best_ms) VALUES (?, ?, ?)",
            (user_id, cube_type, best_val)
        )
    bot_conn.commit()
    bot_conn.close()

    await interaction.response.send_message(
        f"🔔 A new user has been linked.\n"
        f"**Hello `{exact_username}`!**\n"
        f"I'll keep you posted on new PBs and competition updates."
    )

# Slash command: /unuser <username>
@bot.tree.command(name="unuser", description="Unlink a CubeFlow account from this channel")
@app_commands.describe(username="The CubeFlow username to stop tracking in this channel")
async def unsubscribe_user(interaction: discord.Interaction, username: str):
    bot_conn = sqlite3.connect(BOT_STATE_DB_PATH)
    bot_cur = bot_conn.cursor()
    bot_cur.execute(
        "DELETE FROM channel_subscriptions WHERE channel_id = ? AND username = ?",
        (interaction.channel_id, username.strip())
    )
    deleted_count = bot_cur.rowcount
    bot_conn.commit()
    bot_conn.close()

    if deleted_count == 0:
        await interaction.response.send_message(
            f"❌ **`{username}`** is not currently linked to this channel.",
            ephemeral=True
        )
    else:
        await interaction.response.send_message(
            f"🔕 **`{username}`** has been unlinked."
        )

# Background loop every 15 seconds: check new PBs and Marked events
@tasks.loop(seconds=15)
async def check_updates_loop():
    if not APP_DB_PATH.exists():
        return

    bot_conn = sqlite3.connect(BOT_STATE_DB_PATH)
    bot_cur = bot_conn.cursor()
    bot_cur.execute("SELECT DISTINCT user_id, username FROM channel_subscriptions")
    tracked_users = bot_cur.fetchall()

    if not tracked_users:
        bot_conn.close()
        return

    app_conn = sqlite3.connect(APP_DB_PATH)
    app_cur = app_conn.cursor()

    for user_id, username in tracked_users:
        # 1. Check for a new Personal Best (PB) per cube type
        new_bests = get_user_bests_by_cube(app_conn, user_id)
        for cube_type, new_best in new_bests.items():
            bot_cur.execute(
                "SELECT best_ms FROM user_pb_tracker WHERE user_id = ? AND cube_type = ?",
                (user_id, cube_type)
            )
            tracker_row = bot_cur.fetchone()
            old_best = tracker_row[0] if tracker_row else None

            if new_best is not None and (old_best is None or new_best < old_best):
                bot_cur.execute(
                    "INSERT OR REPLACE INTO user_pb_tracker (user_id, cube_type, best_ms) VALUES (?, ?, ?)",
                    (user_id, cube_type, new_best)
                )
                bot_conn.commit()

                bot_cur.execute("SELECT channel_id FROM channel_subscriptions WHERE user_id = ?", (user_id,))
                channels = [r[0] for r in bot_cur.fetchall()]
                seconds = new_best / 1000.0
                msg = f"🏆 **{username}** just beat their personal record!\n"
                msg += f"Cube: (**{cube_type}**)\n"
                msg += f"Time: **{seconds:.2f} seconds**!\n"
                msg += f"🎉 Congratulations!"
                for ch_id in channels:
                    channel = bot.get_channel(ch_id)
                    if channel:
                        await channel.send(msg)

        # 2. Check Marked WCA events saved in DB
        app_cur.execute("SELECT comp_id, comp_name FROM marked_events WHERE user_id = ?", (user_id,))
        marked_rows = app_cur.fetchall()
        for comp_id, comp_name in marked_rows:
            bot_cur.execute(
                "SELECT 1 FROM notified_marked_events WHERE user_id = ? AND comp_id = ?",
                (user_id, comp_id)
            )
            if bot_cur.fetchone():
                continue

            status = fetch_wca_comp_status(comp_id)
            if status in ("cancelled", "deleted"):
                bot_cur.execute(
                    "INSERT INTO notified_marked_events (user_id, comp_id) VALUES (?, ?)",
                    (user_id, comp_id)
                )
                bot_conn.commit()

                bot_cur.execute("SELECT channel_id FROM channel_subscriptions WHERE user_id = ?", (user_id,))
                channels = [r[0] for r in bot_cur.fetchall()]
                msg = f"⚠️ **{username}**: the event you saved (**{comp_name}**) has been cancelled!"
                for ch_id in channels:
                    channel = bot.get_channel(ch_id)
                    if channel:
                        await channel.send(msg)

    app_conn.close()
    bot_conn.close()


if __name__ == "__main__":
    if not TOKEN:
        raise RuntimeError("DISCORD_BOT_TOKEN not found in .env file!")
    init_bot_db()
    bot.run(TOKEN)