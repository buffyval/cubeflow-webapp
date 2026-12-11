// --- ELEMENTI DOM ---
const timerDisplay = document.getElementById('timer-display');
const timerHint = document.getElementById('timer-hint');
const timerTouchArea = document.getElementById('timer-touch-area');

const toggleIgnoreSolve = document.getElementById('toggle-ignore-solve');
const ignoreWrapper = document.getElementById('ignore-wrapper');

// Impedisce che cliccare o toccare nella zona dell'interruttore avvii il cronometro
ignoreWrapper.addEventListener('mousedown', (e) => e.stopPropagation());
ignoreWrapper.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
ignoreWrapper.addEventListener('pointerdown', (e) => e.stopPropagation());
toggleIgnoreSolve.addEventListener('change', () => {
    toggleIgnoreSolve.blur(); // FONDAMENTALE: toglie il focus così la Spacebar non lo tocca mai!
    ignoreWrapper.classList.toggle('active-practice', toggleIgnoreSolve.checked);
});

const scrambleText = document.getElementById('scramble-text');
const btnNewScramble = document.getElementById('btn-new-scramble');

const manualInput = document.getElementById('manual-input');
const manualScrambleError = document.getElementById('manual-scramble-error');

// Valida la notazione WCA
function isValidWCAScramble(rawInput) {
    const trimmed = rawInput.trim();
    if (!trimmed) return false;

    const moves = trimmed.split(/\s+/);
    const wcaMovePattern = /^([RLUDFB]w?|[rludfb])(2|')?$/;

    return moves.every(move => wcaMovePattern.test(move));
}

function validateAndConfirmManualScramble() {
    const raw = manualInput.value.trim();

    if (!isValidWCAScramble(raw)) {
        manualInput.classList.add('input-invalid');
        manualScrambleError.textContent = 'Invalid input.';
        manualScrambleError.classList.remove('hidden');
        return false;
    }

    // Input valido: normalizza gli spazi, nascondi l'errore e togli il focus così puoi usare la Spacebar
    manualInput.value = raw.split(/\s+/).join(' ');
    manualInput.classList.remove('input-invalid');
    manualScrambleError.classList.add('hidden');
    manualInput.blur();
    return true;
}

// Conferma premendo Invio (Enter)
manualInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        validateAndConfirmManualScramble();
    }
});

// Nasconde l'errore rosso mentre l'utente corregge il testo
manualInput.addEventListener('input', () => {
    manualInput.classList.remove('input-invalid');
    manualScrambleError.classList.add('hidden');
});

const modeButtons = document.querySelectorAll('.mode-btn');

// Viste Scramble
const views = {
    auto: document.getElementById('auto-scramble-view'),
    manual: document.getElementById('manual-scramble-view'),
    free: document.getElementById('free-scramble-view')
};

// Statistiche DOM
const statLast = document.getElementById('stat-last');
const statPb = document.getElementById('stat-pb');
const statAo5 = document.getElementById('stat-ao5');
const statAo12 = document.getElementById('stat-ao12');
const timesList = document.getElementById('times-list');
const btnClear = document.getElementById('btn-clear');

// --- STATO DELL'APPLICAZIONE ---
let state = 'IDLE'; // IDLE | HOLDING | READY | RUNNING | STOPPED
let holdTimeout = null;
let startTime = 0;
let animationFrameId = null;
let currentMode = 'auto';
let currentCubeType = '3x3'; // '2x2' | '3x3' | '4x4'
const cubeTypeSelect = document.getElementById('cube-type-select');

cubeTypeSelect.addEventListener('mousedown', (e) => e.stopPropagation());
cubeTypeSelect.addEventListener('change', () => {
    cubeTypeSelect.blur(); // Toglie subito il focus così la barra spaziatrice non apre la tendina
    currentCubeType = cubeTypeSelect.value;

    // Il solver 3D è specifico per il 3x3: mostra il bottone solo per 3x3
    if (typeof btnOpenCubeModal !== 'undefined' && btnOpenCubeModal) {
        btnOpenCubeModal.classList.toggle('hidden', currentCubeType !== '3x3');
    }

    if (currentMode === 'auto') {
        generateScramble();
    }
});
let currentScramble = '';
let sessionSolves = JSON.parse(localStorage.getItem('cubeflow_session_solves')) || [];
let allSolves = [];
if (!JSON.parse(localStorage.getItem('cubeflow_user'))) {
    allSolves = [...sessionSolves];
}

// --- 1. GENERATORE DI SCRAMBLE WCA (2x2, 3x3, 4x4) ---
function generateScramble() {
    const modifiers = ['', "'", '2'];
    let sequence = [];

    if (currentCubeType === '2x2') {
        // WCA 2x2: 9-11 mosse solo su R, U, F (nessuna faccia consecutiva uguale)
        const faces2x2 = ['R', 'U', 'F'];
        const length = 10;
        let lastFace = '';

        while (sequence.length < length) {
            const face = faces2x2[Math.floor(Math.random() * faces2x2.length)];
            if (face === lastFace) continue;
            const mod = modifiers[Math.floor(Math.random() * modifiers.length)];
            sequence.push(face + mod);
            lastFace = face;
        }
    } else if (currentCubeType === '4x4') {
        // WCA 4x4: ~42 mosse con strati esterni + strati larghi (Rw, Uw, Fw)
        const moves4x4 = [
            { move: 'R', axis: 'x', layer: 1 },
            { move: 'L', axis: 'x', layer: -1 },
            { move: 'Rw', axis: 'x', layer: 2 },
            { move: 'U', axis: 'y', layer: 1 },
            { move: 'D', axis: 'y', layer: -1 },
            { move: 'Uw', axis: 'y', layer: 2 },
            { move: 'F', axis: 'z', layer: 1 },
            { move: 'B', axis: 'z', layer: -1 },
            { move: 'Fw', axis: 'z', layer: 2 }
        ];
        const length = 42;
        let lastAxis = '';
        let usedLayersOnAxis = new Set();

        while (sequence.length < length) {
            const candidate = moves4x4[Math.floor(Math.random() * moves4x4.length)];
            if (candidate.axis === lastAxis) {
                if (usedLayersOnAxis.has(candidate.layer)) continue;
            } else {
                lastAxis = candidate.axis;
                usedLayersOnAxis.clear();
            }
            usedLayersOnAxis.add(candidate.layer);
            const mod = modifiers[Math.floor(Math.random() * modifiers.length)];
            sequence.push(candidate.move + mod);
        }
    } else {
        // WCA 3x3: 20 mosse sulle 6 facce con filtro anti-ridondanza su assi opposti
        const faces3x3 = ['R', 'L', 'U', 'D', 'F', 'B'];
        const opposite = { R: 'L', L: 'R', U: 'D', D: 'U', F: 'B', B: 'F' };
        const length = 20;
        let lastFace = '';
        let secondLastFace = '';

        while (sequence.length < length) {
            const face = faces3x3[Math.floor(Math.random() * faces3x3.length)];
            if (face === lastFace || (face === secondLastFace && opposite[face] === lastFace)) {
                continue;
            }
            const mod = modifiers[Math.floor(Math.random() * modifiers.length)];
            sequence.push(face + mod);
            secondLastFace = lastFace;
            lastFace = face;
        }
    }

    currentScramble = sequence.join(' ');
    scrambleText.textContent = currentScramble;
    scrambleText.classList.toggle('scramble-4x4', currentCubeType === '4x4');
}

// Cambio modalità Scramble (Generato / Manuale / Libero)
modeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        btn.blur(); // Toglie il focus dal bottone così la barra spaziatrice non lo riclicca!
        modeButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        currentMode = btn.dataset.mode;
        Object.values(views).forEach(v => v.classList.add('hidden'));
        views[currentMode].classList.remove('hidden');

        if (currentMode === 'auto' && !currentScramble) generateScramble();
    });
});

btnNewScramble.addEventListener('click', () => {
    btnNewScramble.blur();
    generateScramble();
});

// --- 2. LOGICA DEL CRONOMETRO FLUIDO (2 cifre decimali) ---
function formatTime(ms) {
    const totalSeconds = ms / 1000;
    if (totalSeconds < 60) {
        return totalSeconds.toFixed(2); // Es: 12.48
    }
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = (totalSeconds % 60).toFixed(2).padStart(5, '0');
    return `${minutes}:${seconds}`; // Es: 1:04.25
}

function renderTimerValue(ms) {
    const formatted = formatTime(ms);
    const dotIndex = formatted.indexOf('.');
    if (dotIndex === -1) return formatted;
    const mainPart = formatted.slice(0, dotIndex);
    const decimalPart = formatted.slice(dotIndex);
    return `${mainPart}<span class="timer-decimals">${decimalPart}</span>`;
}

function updateTimerLoop() {
    if (state !== 'RUNNING') return;
    const elapsed = performance.now() - startTime;
    timerDisplay.innerHTML = renderTimerValue(elapsed);
    animationFrameId = requestAnimationFrame(updateTimerLoop);
}

function handlePressStart() {

    // Se il modale di login o il modale del cubo sono aperti, non attivare il timer
    if (!document.getElementById('auth-modal').classList.contains('hidden')) return;
    if (!document.getElementById('cube-modal').classList.contains('hidden')) return;

    // Se l'utente sta scrivendo nello scramble manuale, non attivare il timer
    if (document.activeElement === manualInput) return;

    if (state === 'RUNNING') {
        // FERMA IL TIMER
        state = 'STOPPED';
        document.body.classList.remove('solving-mode');
        cancelAnimationFrame(animationFrameId);
        const finalMs = performance.now() - startTime;
        timerDisplay.innerHTML = renderTimerValue(finalMs);
        timerDisplay.className = 'timer-digits';
        timerHint.classList.remove('fade');

        if (!toggleIgnoreSolve.checked) {
         recordSolve(finalMs);
         if (currentMode === 'auto') generateScramble();
        }
       return;
    }

    if (state === 'IDLE' || state === 'STOPPED') {
        state = 'HOLDING';
        timerDisplay.className = 'timer-digits holding';
        // Dopo 300ms di pressione diventa verde ("Pronto!") come nei timer ufficiali Stackmat
        holdTimeout = setTimeout(() => {
            if (state === 'HOLDING') {
                state = 'READY';
                timerDisplay.className = 'timer-digits ready';
                timerDisplay.innerHTML = renderTimerValue(0);
            }
        }, 300);
    }
}

function handlePressEnd() {

    if (!document.getElementById('auth-modal').classList.contains('hidden')) return;
    if (!document.getElementById('cube-modal').classList.contains('hidden')) return;

    if (document.activeElement === manualInput) return;

    if (state === 'HOLDING') {
        // Rilasciato troppo presto
        clearTimeout(holdTimeout);
        state = 'IDLE';
        timerDisplay.className = 'timer-digits';
    } else if (state === 'READY') {
        // PARTE IL TIMER!
        state = 'RUNNING';
        document.body.classList.add('solving-mode');
        timerDisplay.className = 'timer-digits running';
        timerHint.classList.add('fade');
        startTime = performance.now();
        animationFrameId = requestAnimationFrame(updateTimerLoop);
    } else if (state === 'STOPPED') {
        state = 'IDLE';
    }
}

// Eventi Tastiera (Barra Spaziatrice)
window.addEventListener('keydown', (e) => {
    const isModalOpen = !authModal.classList.contains('hidden') || !cubeModal.classList.contains('hidden');
    if (e.code === 'Space' && document.activeElement.tagName !== 'INPUT' && !isModalOpen) {
        e.preventDefault(); // Evita lo scroll della pagina
        if (!e.repeat) handlePressStart();
    }
});

window.addEventListener('keyup', (e) => {
    const isModalOpen = !authModal.classList.contains('hidden') || !cubeModal.classList.contains('hidden');
    if (e.code === 'Space' && document.activeElement.tagName !== 'INPUT' && !isModalOpen) {
        e.preventDefault();
        handlePressEnd();
    }
});

// Eventi Puntatore Unificati (Mouse + Touch) con supporto nativo allo scroll
let activePointerId = null;

timerDisplay.addEventListener('pointerdown', (e) => {
    // Su mouse accetta solo il tasto sinistro
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (state === 'RUNNING') return;

    activePointerId = e.pointerId;
    handlePressStart();
});

// Se il timer sta girando, toccare o cliccare OVUNQUE lo ferma subito
document.addEventListener('pointerdown', (e) => {
    if (state === 'RUNNING') {
        activePointerId = null;
        handlePressStart();
    }
});

// Su PC (mouse): permette ancora di avviare il timer cliccando nell'area intorno ai numeri
timerTouchArea.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (e.target === timerDisplay || timerDisplay.contains(e.target)) return;
    activePointerId = e.pointerId;
    handlePressStart();
});

window.addEventListener('pointerup', (e) => {
    if (activePointerId !== null && e.pointerId === activePointerId) {
        activePointerId = null;
        if (state === 'HOLDING' || state === 'READY') {
            handlePressEnd();
        }
    }
});

// Appena il dito inizia a scrollare, il browser mobile lancia pointercancel e annulla il timer
window.addEventListener('pointercancel', (e) => {
    if (activePointerId !== null && e.pointerId === activePointerId) {
        activePointerId = null;
        clearTimeout(holdTimeout);
        if (state === 'HOLDING' || state === 'READY') {
            state = 'IDLE';
            timerDisplay.className = 'timer-digits';
        }
    }
});

// --- 3. REGISTRAZIONE TEMPI E CALCOLO STATISTICHE (PB e Ao5) ---
async function recordSolve(ms) {
    let usedScramble = 'Free Timer';
    if (currentMode === 'auto') usedScramble = `[${currentCubeType}] ${currentScramble}`;
    if (currentMode === 'manual') {
        const manualAlg = manualInput.value.trim() || solutionMovesText.textContent || '3D Custom Setup';
        usedScramble = `[${currentCubeType}] ${manualAlg}`;
    }

    const roundedMs = Math.round(ms);

    // Se l'utente è loggato, salva permanentemente nel database Flask/SQLite
    if (currentUser) {
        try {
            const res = await fetch(`${API_BASE}/solves`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user_id: currentUser.id,
                    time_ms: roundedMs,
                    scramble: usedScramble,
                    penalty: 'OK'
                })
            });
            if (res.ok) {
                const savedSolve = await res.json();
                const solveObj = {
                    id: savedSolve.id,
                    timeMs: savedSolve.time_ms,
                    scramble: savedSolve.scramble,
                    penalty: savedSolve.penalty,
                    createdAt: savedSolve.created_at
                };
                sessionSolves.unshift(solveObj);
                allSolves.unshift(solveObj);
                updateStatsAndList();
                return;
            }
        } catch (err) {
            console.error('Failed to sync solve with backend:', err);
        }
    }

    // Fallback locale se l'utente non ha fatto login
    const localObj = {
        id: Date.now(),
        timeMs: roundedMs,
        scramble: usedScramble,
        penalty: 'OK',
        createdAt: new Date().toISOString()
    };
    sessionSolves.unshift(localObj);
    allSolves.unshift(localObj);
    updateStatsAndList();
}

function calculateAo5() {
    if (sessionSolves.length < 5) return '-';
    // Prende gli ultimi 5 tempi, scarta il migliore e il peggiore, fa la media dei 3 centrali (regola ufficiale WCA!)
    const last5 = sessionSolves.slice(0, 5).map(s => s.timeMs).sort((a, b) => a - b);
    const middle3 = last5.slice(1, 4);
    const avgMs = middle3.reduce((acc, val) => acc + val, 0) / 3;
    return formatTime(avgMs);
}

function calculateAo12() {
    if (sessionSolves.length < 12) return '-';
    const last12 = sessionSolves.slice(0, 12).map(s => getEffectiveTimeMs(s));
    if (last12.filter(t => t === Infinity).length >= 2) return 'DNF';
    last12.sort((a, b) => a - b);
    const middle10 = last12.slice(1, 11);
    const avgMs = middle10.reduce((acc, val) => acc + val, 0) / 10;
    return formatTime(avgMs);
}

function updateStatsAndList() {
    localStorage.setItem('cubeflow_session_solves', JSON.stringify(sessionSolves));

    if (sessionSolves.length === 0) {
        statLast.textContent = '-';
        statPb.textContent = '-';
        statAo5.textContent = '-';
        statAo12.textContent = '-';
        timesList.innerHTML = '<li class="empty-msg">No solves recorded yet. Do your first solve!</li>';
        return;
    }

    statLast.textContent = formatTime(sessionSolves[0].timeMs);
    const bestMs = Math.min(...sessionSolves.map(s => s.timeMs));
    statPb.textContent = formatTime(bestMs);
    statAo5.textContent = calculateAo5();
    statAo12.textContent = calculateAo12();

    timesList.innerHTML = sessionSolves.map((solve, idx) => `
        <li class="time-pill" title="Scramble: ${solve.scramble}">
            <span class="index">#${sessionSolves.length - idx}</span>
            <strong>${formatTime(solve.timeMs)}</strong>
        </li>
    `).join('');
}

btnClear.addEventListener('click', () => {
    sessionSolves = [];
    timerDisplay.innerHTML = renderTimerValue(0);
    updateStatsAndList();
});

// Avvio iniziale
generateScramble();
updateStatsAndList();

// =========================================================
// 4. 3D INTERACTIVE CUBE MODAL & SOLVER (ENGLISH UI)
// =========================================================

const cubeModal = document.getElementById('cube-modal');
const btnOpenCubeModal = document.getElementById('btn-open-cube-modal');
const btnCloseModal = document.getElementById('btn-close-modal');
const cube3d = document.getElementById('cube-3d');
const cubeScene = document.getElementById('cube-scene');
const rotateArrows = document.querySelectorAll('.rotate-arrow');
const colorButtons = document.querySelectorAll('.color-btn');
const btnResetCube = document.getElementById('btn-reset-cube');
const btnGenerateSolution = document.getElementById('btn-generate-solution');
const validationMsg = document.getElementById('cube-validation-msg');
const solutionBox = document.getElementById('solution-box');
const solutionMovesText = document.getElementById('solution-moves-text');
const btnCopySolution = document.getElementById('btn-copy-solution');

let selectedColor = 'W';
let rotX = -25;
let rotY = -35;
let isDragging = false;
let startDragX = 0;
let startDragY = 0;
let solverReady = false;

// Inizializza le tabelle del risolutore in background
if (typeof Cube !== 'undefined') {
    setTimeout(() => {
        Cube.initSolver();
        solverReady = true;
    }, 100);
}

// Genera dinamicamente i 9 quadratini (sticker) per ciascuna delle 6 facce
const faceElements = document.querySelectorAll('.face');
faceElements.forEach(faceEl => {
    const faceCode = faceEl.dataset.face;
    for (let i = 0; i < 9; i++) {
        const sticker = document.createElement('div');
        sticker.className = 'sticker';
        sticker.dataset.face = faceCode;
        sticker.dataset.index = i;
        sticker.dataset.color = 'GRAY';

        sticker.addEventListener('click', (e) => {
            e.stopPropagation(); // Evita conflitti col trascinamento
            sticker.dataset.color = selectedColor;
            validateStickerCounts();
        });

        faceEl.appendChild(sticker);
    }
});

// Apertura e chiusura Modale
btnOpenCubeModal.addEventListener('click', () => {
    btnOpenCubeModal.blur();
    cubeModal.classList.remove('hidden');
});

btnCloseModal.addEventListener('click', () => {
    cubeModal.classList.add('hidden');
});

cubeModal.addEventListener('click', (e) => {
    if (e.target === cubeModal) cubeModal.classList.add('hidden');
});

// Selezione colore dalla tavolozza
colorButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        colorButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedColor = btn.dataset.color;
    });
});

// Aggiorna rotazione 3D del cubo
function updateCubeRotation() {
    cube3d.style.transform = `rotateX(${rotX}deg) rotateY(${rotY}deg)`;
}

// Rotazione tramite Frecce Direzionali
rotateArrows.forEach(arrow => {
    arrow.addEventListener('click', () => {
        const dir = arrow.dataset.rot;
        rotX = Math.round(rotX / 90) * 90;
        rotY = Math.round(rotY / 90) * 90;

        if (dir === 'up') rotX -= 90;
        if (dir === 'down') rotX += 90;
        if (dir === 'left') rotY += 90;
        if (dir === 'right') rotY -= 90;
        updateCubeRotation();
    });
});

// Rotazione tramite trascinamento cursore / mouse
cubeScene.addEventListener('mousedown', (e) => {
    isDragging = true;
    startDragX = e.clientX;
    startDragY = e.clientY;
    cube3d.classList.add('dragging');
});

window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startDragX;
    const dy = e.clientY - startDragY;
    rotY += dx * 0.6;
    rotX -= dy * 0.6;
    startDragX = e.clientX;
    startDragY = e.clientY;
    updateCubeRotation();
});

window.addEventListener('mouseup', () => {
    if (isDragging) {
        isDragging = false;
        cube3d.classList.remove('dragging');
    }
});

// Reset tutti i quadratini a Grigio
btnResetCube.addEventListener('click', () => {
    document.querySelectorAll('.sticker').forEach(s => s.dataset.color = 'GRAY');
    solutionBox.classList.add('hidden');
    validationMsg.className = 'validation-msg';
    validationMsg.textContent = 'Cube reset. Paint all 54 stickers (9 per color).';
});

// Controllo in tempo reale del conteggio colori
function validateStickerCounts() {
    const counts = { W: 0, G: 0, R: 0, B: 0, O: 0, Y: 0, GRAY: 0 };
    document.querySelectorAll('.sticker').forEach(s => {
        counts[s.dataset.color]++;
    });

    if (counts.GRAY > 0) {
        validationMsg.className = 'validation-msg';
        validationMsg.textContent = `Remaining gray stickers: ${counts.GRAY}`;
        return false;
    }

    const colorNames = { W: 'White', G: 'Green', R: 'Red', B: 'Blue', O: 'Orange', Y: 'Yellow' };
    for (const [code, name] of Object.entries(colorNames)) {
        if (counts[code] !== 9) {
            validationMsg.className = 'validation-msg error';
            validationMsg.textContent = `Invalid count: ${name} has ${counts[code]} stickers (must be 9).`;
            return false;
        }
    }

    validationMsg.className = 'validation-msg success';
    validationMsg.textContent = 'All 54 stickers valid! Ready to generate solution.';
    return true;
}

// Calcolo dell'algoritmo di risoluzione
btnGenerateSolution.addEventListener('click', () => {
    if (!validateStickerCounts()) return;

    // I centri (indice 4 di ogni faccia) definiscono quale colore corrisponde a U, R, F, D, L, B
    const faceOrder = ['U', 'R', 'F', 'D', 'L', 'B'];
    const colorToFace = {};

    for (const f of faceOrder) {
        const centerSticker = document.querySelector(`.face-${f} .sticker[data-index="4"]`);
        const centerColor = centerSticker.dataset.color;
        if (colorToFace[centerColor]) {
            validationMsg.className = 'validation-msg error';
            validationMsg.textContent = 'Error: Each center piece (middle tile) must have a unique color.';
            return;
        }
        colorToFace[centerColor] = f;
    }

    // Costruisce la stringa di 54 caratteri nel formato URFDLB richiesto da Kociemba
    let stateString = '';
    for (const f of faceOrder) {
        const stickers = document.querySelectorAll(`.face-${f} .sticker`);
        stickers.forEach(s => {
            stateString += colorToFace[s.dataset.color];
        });
    }

    try {
        if (typeof Cube === 'undefined') {
            throw new Error('Solver library not loaded. Check your internet connection.');
        }
        if (!solverReady) {
            Cube.initSolver();
            solverReady = true;
        }
        const cubeInstance = Cube.fromString(stateString);
        const solutionMoves = cubeInstance.solve();

        solutionMovesText.textContent = solutionMoves || 'Cube is already solved!';
        solutionBox.classList.remove('hidden');
    } catch (err) {
        solutionBox.classList.add('hidden');
        validationMsg.className = 'validation-msg error';
        validationMsg.textContent = 'Impossible cube configuration! Check corner/edge colors.';
    }
});

// Copia le mosse della soluzione negli appunti
btnCopySolution.addEventListener('click', () => {
    navigator.clipboard.writeText(solutionMovesText.textContent);
    btnCopySolution.textContent = 'Copied!';
    setTimeout(() => {
        btnCopySolution.textContent = 'Copy';
    }, 1500);
});

// =========================================================
// 5. AUTHENTICATION & ACCOUNT MANAGEMENT (FLASK BACKEND)
// =========================================================
const API_BASE = 'http://127.0.0.1:5000/api';

const btnAuth = document.getElementById('btn-auth');
const authModal = document.getElementById('auth-modal');
const btnCloseAuth = document.getElementById('btn-close-auth');
const authModalTitle = document.getElementById('auth-modal-title');
const authFormView = document.getElementById('auth-form-view');
const authProfileView = document.getElementById('auth-profile-view');
const authTabs = document.querySelectorAll('.auth-tab');
const authForm = document.getElementById('auth-form');
const authEmailGroup = document.getElementById('auth-email-group');
const authEmailInput = document.getElementById('auth-email');
const authUsernameInput = document.getElementById('auth-username');
const authPasswordInput = document.getElementById('auth-password');

const btnTogglePassword = document.getElementById('btn-toggle-password');
const eyeIconOpen = document.getElementById('eye-icon-open');
const eyeIconClosed = document.getElementById('eye-icon-closed');

btnTogglePassword.addEventListener('click', () => {
    const isHidden = authPasswordInput.type === 'password';
    authPasswordInput.type = isHidden ? 'text' : 'password';
    eyeIconOpen.classList.toggle('hidden', !isHidden);
    eyeIconClosed.classList.toggle('hidden', isHidden);
    btnTogglePassword.title = isHidden ? 'Hide password' : 'Show password';
});

const btnAuthSubmit = document.getElementById('btn-auth-submit');
const authMsg = document.getElementById('auth-msg');
const btnLogout = document.getElementById('btn-logout');
const btnDeleteAccount = document.getElementById('btn-delete-account');

let authMode = 'login'; // 'login' | 'register'
let currentUser = JSON.parse(localStorage.getItem('cubeflow_user')) || null;

// Aggiorna la navbar e la vista del modale in base allo stato login
function updateAuthUI() {
    if (currentUser) {
        btnAuth.textContent = `👤 ${currentUser.username}`;
        authModalTitle.textContent = 'Your Account';
        authFormView.classList.add('hidden');
        authProfileView.classList.remove('hidden');
        document.getElementById('profile-avatar').textContent = currentUser.username[0];
        document.getElementById('profile-username').textContent = currentUser.username;
        document.getElementById('profile-email').textContent = currentUser.email;
    } else {
        btnAuth.textContent = 'Login';
        authModalTitle.textContent = authMode === 'login' ? 'Sign In to CubeFlow' : 'Create an Account';
        authProfileView.classList.add('hidden');
        authFormView.classList.remove('hidden');
    }
}

// Apri / Chiudi modale Login
btnAuth.addEventListener('click', () => {
    btnAuth.blur();
    authMsg.textContent = '';
    authMsg.className = 'validation-msg';
    authPasswordInput.type = 'password';
    eyeIconOpen.classList.add('hidden');
    eyeIconClosed.classList.remove('hidden');
    updateAuthUI();
    authModal.classList.remove('hidden');
});

btnCloseAuth.addEventListener('click', () => authModal.classList.add('hidden'));
authModal.addEventListener('click', (e) => {
    if (e.target === authModal) authModal.classList.add('hidden');
});

// Switch tra scheda Login e scheda Register
authTabs.forEach(tab => {
    tab.addEventListener('click', () => {
        authTabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        authMode = tab.dataset.authTab;
        authMsg.textContent = '';

        if (authMode === 'register') {
            authModalTitle.textContent = 'Create an Account';
            authEmailGroup.classList.remove('hidden');
            authEmailInput.required = true;
            btnAuthSubmit.textContent = 'Create Account';
        } else {
            authModalTitle.textContent = 'Sign In to CubeFlow';
            authEmailGroup.classList.add('hidden');
            authEmailInput.required = false;
            btnAuthSubmit.textContent = 'Sign In';
        }
    });
});

// Invio form Login o Registrazione al Backend Flask
authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authMsg.className = 'validation-msg';
    authMsg.textContent = 'Connecting to server...';

    const endpoint = authMode === 'login' ? '/login' : '/register';
    const payload = {
        username: authUsernameInput.value.trim(),
        password: authPasswordInput.value
    };
    if (authMode === 'register') {
        payload.email = authEmailInput.value.trim();
    }

    try {
        const res = await fetch(`${API_BASE}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();

        if (!res.ok) {
            authMsg.className = 'validation-msg error';
            authMsg.textContent = data.error || 'Authentication failed';
            return;
        }

        // Salva l'utente loggato in localStorage
        currentUser = data.user;
        localStorage.setItem('cubeflow_user', JSON.stringify(currentUser));
        authForm.reset();
        updateAuthUI();
        loadUserSolves();
        authModal.classList.add('hidden');
    } catch (err) {
        authMsg.className = 'validation-msg error';
        authMsg.textContent = 'Server offline! Please wait until the owner starts the server.';
    }
});

// Azzera completamente tutto il sito (Timer, Stats, WCA Events, AI Coach)
function resetAllAppState() {
    currentUser = null;
    localStorage.removeItem('cubeflow_user');

    // 1. Azzera Timer e sessione
    sessionSolves = [];
    localStorage.removeItem('cubeflow_session_solves');
    timerDisplay.innerHTML = typeof renderTimerValue === 'function' ? renderTimerValue(0) : '0.00';
    updateStatsAndList();
    if (currentMode === 'auto') generateScramble();

    // 2. Azzera Stats
    allSolves = [];
    if (typeof renderStatsPage === 'function') renderStatsPage();

    // 3. Azzera gare segnate in WCA Events
    markedCompetitions = [];
    localStorage.removeItem('cubeflow_marked_wca');
    if (typeof renderWcaCompetitions === 'function') renderWcaCompetitions();

    // 4. Azzera AI Coach
    coachHistory = [];
    coachLang = 'en';
    coachInitialized = false;
    localStorage.removeItem('cubeflow_coach_history');
    localStorage.removeItem('cubeflow_coach_lang');
    if (typeof coachMessages !== 'undefined' && coachMessages) coachMessages.innerHTML = '';

    // 5. Torna alla schermata Timer
    if (typeof switchMainView === 'function') switchMainView(navTimer, timerView);

    updateAuthUI();
}

// Logout
btnLogout.addEventListener('click', () => {
    resetAllAppState();
    authModal.classList.add('hidden');
});

// Delete Account (chiama DELETE /api/users/<id>)
btnDeleteAccount.addEventListener('click', async () => {
    if (!currentUser) return;
    const confirmed = confirm(`Are you sure you want to permanently delete "${currentUser.username}" and all saved solves?`);
    if (!confirmed) return;

    try {
        const res = await fetch(`${API_BASE}/users/${currentUser.id}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            resetAllAppState();
            authModal.classList.add('hidden');
            alert('Account deleted successfully.');
        }
    } catch (err) {
        alert('Could not reach the server to delete account.');
    }
});

// Inizializza stato pulsante al caricamento pagina
updateAuthUI();


// =========================================================
// 6. STATS VIEW, CHART.JS & CRUD PENALTIES
// =========================================================
const navTimer = document.getElementById('nav-timer');
const navStats = document.getElementById('nav-stats');
const timerView = document.getElementById('timer-view');
const statsView = document.getElementById('stats-view');
const statsTableBody = document.getElementById('stats-table-body');
const chartEmptyMsg = document.getElementById('chart-empty-msg');
const solvesChartCanvas = document.getElementById('solves-chart');

const statsCubeFilter = document.getElementById('stats-cube-filter');
let selectedStatsCube = '3x3';

statsCubeFilter.addEventListener('change', () => {
    selectedStatsCube = statsCubeFilter.value;
    renderStatsPage();
});

// Filtra le solve in base al cubo selezionato nella tendina (2x2, 3x3, 4x4)
function getFilteredStatsSolves() {
    return allSolves.filter(s => {
        if (s.scramble.startsWith('[2x2]')) return selectedStatsCube === '2x2';
        if (s.scramble.startsWith('[4x4]')) return selectedStatsCube === '4x4';
        // Le solve con [3x3] oppure le vecchie solve senza tag vengono assegnate al 3x3
        return selectedStatsCube === '3x3';
    });
}

let solvesChartInstance = null;
const chartOfflineMsg = document.getElementById('chart-offline-msg');
let isServerOffline = false;

// Calcola il tempo effettivo tenendo conto della penalità (+2 o DNF)
function getEffectiveTimeMs(solve) {
    if (solve.penalty === 'DNF') return Infinity;
    if (solve.penalty === '+2') return solve.timeMs + 2000;
    return solve.timeMs;
}

function formatSolveWithPenalty(solve) {
    if (solve.penalty === 'DNF') return 'DNF';
    if (solve.penalty === '+2') return `${formatTime(solve.timeMs + 2000)}+`;
    return formatTime(solve.timeMs);
}

// Cambio vista tra Timer e Stats
navTimer.addEventListener('click', (e) => {
    e.preventDefault();
    navTimer.classList.add('active');
    navStats.classList.remove('active');
    timerView.classList.remove('hidden');
    statsView.classList.add('hidden');
});

navStats.addEventListener('click', (e) => {
    e.preventDefault();
    navStats.classList.add('active');
    navTimer.classList.remove('active');
    statsView.classList.remove('hidden');
    timerView.classList.add('hidden');
    renderStatsPage();
});

// Disegna e aggiorna la pagina Stats + Grafico
function calculateGlobalAo5(filteredSolves) {
    if (filteredSolves.length < 5) return '-';
    const last5 = filteredSolves.slice(0, 5).map(s => getEffectiveTimeMs(s));
    if (last5.filter(t => t === Infinity).length >= 2) return 'DNF';
    last5.sort((a, b) => a - b);
    const avgMs = (last5[1] + last5[2] + last5[3]) / 3;
    return formatTime(avgMs);
}

function calculateGlobalAo12(filteredSolves) {
    if (filteredSolves.length < 12) return '-';
    const last12 = filteredSolves.slice(0, 12).map(s => getEffectiveTimeMs(s));
    if (last12.filter(t => t === Infinity).length >= 2) return 'DNF';
    last12.sort((a, b) => a - b);
    const middle10 = last12.slice(1, 11);
    const avgMs = middle10.reduce((acc, val) => acc + val, 0) / 10;
    return formatTime(avgMs);
}

function formatSolveDate(isoString) {
    if (!isoString) return '-';
    const date = new Date(isoString);
    return date.toLocaleDateString('it-IT', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
}

function cleanScrambleDisplay(scrambleStr) {
    if (!scrambleStr) return '';
    return scrambleStr.replace(/^\[(2x2|3x3|4x4)\]\s*/i, '');
}

function renderStatsPage() {
    const filteredSolves = getFilteredStatsSolves();
    const validSolves = filteredSolves.filter(s => s.penalty !== 'DNF');
    document.getElementById('stats-page-count').textContent = filteredSolves.length;

    if (validSolves.length > 0) {
        const best = Math.min(...validSolves.map(s => getEffectiveTimeMs(s)));
        document.getElementById('stats-page-pb').textContent = formatTime(best);
    } else {
        document.getElementById('stats-page-pb').textContent = '-';
    }
    document.getElementById('stats-page-ao5').textContent = calculateGlobalAo5(filteredSolves);
    document.getElementById('stats-page-ao12').textContent = calculateGlobalAo12(filteredSolves);

    if (filteredSolves.length === 0) {
        statsTableBody.innerHTML = `<tr><td colspan="5" class="empty-msg">No ${selectedStatsCube} solves recorded yet.</td></tr>`;
    } else {
        statsTableBody.innerHTML = filteredSolves.map(s => {
            const cleanScramble = cleanScrambleDisplay(s.scramble);
            return `
            <tr>
                <td class="date-cell">${formatSolveDate(s.createdAt)}</td>
                <td class="mono-time">${formatSolveWithPenalty(s)}</td>
                <td class="scramble-cell">
                    <div class="scramble-cell-wrapper">
                        <span class="scramble-full-text">${cleanScramble}</span>
                        <button class="btn-copy-scramble" onclick="copyScrambleText(this, '${cleanScramble.replace(/'/g, "\\'")}')" title="Copy scramble">Copy</button>
                    </div>
                </td>
                <td>
                    <div class="penalty-group">
                        <button class="btn-pen ${s.penalty === 'OK' ? 'active-ok' : ''}" onclick="updatePenalty(${s.id}, 'OK')">OK</button>
                        <button class="btn-pen ${s.penalty === '+2' ? 'active-plus2' : ''}" onclick="updatePenalty(${s.id}, '+2')">+2</button>
                        <button class="btn-pen ${s.penalty === 'DNF' ? 'active-dnf' : ''}" onclick="updatePenalty(${s.id}, 'DNF')">DNF</button>
                    </div>
                </td>
                <td>
                    <button class="btn-text-danger" onclick="deleteSingleSolve(${s.id})">Delete</button>
                </td>
            </tr>
        `;
        }).join('');
    }

    renderProgressionChart(filteredSolves);
}

 // funzione ausiliare per copiare lo scramble negli appunti e mostrare un feedback temporaneo (copied!)
function copyScrambleText(btnElement, scrambleStr) {
    navigator.clipboard.writeText(scrambleStr);
    const originalText = btnElement.textContent;
    btnElement.textContent = 'Copied!';
    btnElement.classList.add('copied');
    setTimeout(() => {
        btnElement.textContent = originalText;
        btnElement.classList.remove('copied');
    }, 1500);
}

async function renderProgressionChart(filteredSolves = getFilteredStatsSolves()) {
    const chronologicalValid = [...filteredSolves].reverse().filter(s => s.penalty !== 'DNF');

    if (chronologicalValid.length < 2) {
        solvesChartCanvas.classList.add('hidden');
        chartEmptyMsg.classList.remove('hidden');
        if (solvesChartInstance) {
            solvesChartInstance.destroy();
            solvesChartInstance = null;
        }
    } else {
        solvesChartCanvas.classList.remove('hidden');
        chartEmptyMsg.classList.add('hidden');

        const labels = chronologicalValid.map((_, i) => `#${i + 1}`);
        const singleTimes = chronologicalValid.map(s => +(getEffectiveTimeMs(s) / 1000).toFixed(2));

        const ao5Series = chronologicalValid.map((_, idx, arr) => {
            if (idx < 4) return null;
            const window5 = arr.slice(idx - 4, idx + 1).map(x => getEffectiveTimeMs(x)).sort((a, b) => a - b);
            const avg3 = (window5[1] + window5[2] + window5[3]) / 3;
            return +(avg3 / 1000).toFixed(2);
        });

        if (solvesChartInstance) solvesChartInstance.destroy();

        solvesChartInstance = new Chart(solvesChartCanvas, {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Single Solve (s)',
                        data: singleTimes,
                        borderColor: '#38bdf8',
                        backgroundColor: 'rgba(56, 189, 248, 0.15)',
                        tension: 0.3,
                        pointRadius: 4
                    },
                    {
                        label: 'Ao5 Trend (s)',
                        data: ao5Series,
                        borderColor: '#10b981',
                        borderDash: [5, 5],
                        tension: 0.35,
                        pointRadius: 3
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: '#f1f5f9' } }
                },
                scales: {
                    x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255,255,255,0.05)' } },
                    y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255,255,255,0.05)' } }
                }
            }
        });
    }

    // Controlla se l'utente è LOGGATO e se il server Flask è SPENTO
    const offlineBanner = document.getElementById('chart-offline-msg');
    if (!offlineBanner) return;

    if (!currentUser) {
        offlineBanner.classList.add('hidden');
        return;
    }

    try {
        await fetch(`${API_BASE}/users/${currentUser.id}/solves`);
        // Server ACCESO -> nascondi l'avviso
        offlineBanner.classList.add('hidden');
    } catch (err) {
        // Utente LOGGATO + Server SPENTO -> mostra l'avviso
        offlineBanner.classList.remove('hidden');
    }
}

// Aggiorna la penalità (OK, +2, DNF) senza lag anche a server offline
async function updatePenalty(solveId, newPenalty) {
    const target = allSolves.find(s => s.id === solveId);
    if (!target || target.penalty === newPenalty) return;

    // 1. Aggiorna subito i dati e l'interfaccia (zero lag)
    target.penalty = newPenalty;
    const sessionTarget = sessionSolves.find(s => s.id === solveId);
    if (sessionTarget) sessionTarget.penalty = newPenalty;

    if (!currentUser) {
        localStorage.setItem('cubeflow_session_solves', JSON.stringify(allSolves));
    }

    updateStatsAndList();
    renderStatsPage();

    // 2. Sincronizza col backend solo se l'utente è loggato
    if (currentUser) {
        try {
            await fetch(`${API_BASE}/solves/${solveId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ penalty: newPenalty })
            });
        } catch (err) {
            console.warn('Server offline: modifica penalità salvata solo localmente.', err);
        }
    }
}

// Elimina una singola solve senza lag anche a server offline
async function deleteSingleSolve(solveId) {
    // 1. Rimuovi subito dai dati e aggiorna l'interfaccia (zero lag)
    allSolves = allSolves.filter(s => s.id !== solveId);
    sessionSolves = sessionSolves.filter(s => s.id !== solveId);

    if (!currentUser) {
        localStorage.setItem('cubeflow_session_solves', JSON.stringify(allSolves));
    }

    updateStatsAndList();
    renderStatsPage();

    // 2. Sincronizza col backend solo se l'utente è loggato
    if (currentUser) {
        try {
            await fetch(`${API_BASE}/solves/${solveId}`, {
                method: 'DELETE'
            });
        } catch (err) {
            console.warn('Server offline: eliminazione eseguita solo localmente.', err);
        }
    }
}

document.getElementById('btn-stats-clear-all').addEventListener('click', async () => {
    const filteredSolves = getFilteredStatsSolves();
    if (filteredSolves.length === 0) return;

    const confirmMsg = currentUser
        ? `Delete all saved ${selectedStatsCube} solves permanently from your account?`
        : `Delete all ${selectedStatsCube} solves from your current session?`;

    if (!confirm(confirmMsg)) return;

    const idsToDelete = new Set(filteredSolves.map(s => s.id));

    if (currentUser) {
        try {
            await Promise.all(
                filteredSolves.map(s => fetch(`${API_BASE}/solves/${s.id}`, { method: 'DELETE' }))
            );
        } catch (err) {
            console.warn('Server offline: solves cleared locally.', err);
        }
    }

    allSolves = allSolves.filter(s => !idsToDelete.has(s.id));
    sessionSolves = sessionSolves.filter(s => !idsToDelete.has(s.id));

    if (!currentUser) {
        localStorage.setItem('cubeflow_session_solves', JSON.stringify(sessionSolves));
    }

    updateStatsAndList();
    renderStatsPage();
});

// Carica lo storico tempi dal database SQLite quando l'utente è loggato
async function loadUserSolves() {
    if (!currentUser) {
        isServerOffline = false;
        return;
    }
    try {
        const res = await fetch(`${API_BASE}/users/${currentUser.id}/solves`);
        if (res.ok) {
            isServerOffline = false;
            const dbSolves = await res.json();
            allSolves = dbSolves.map(s => ({
                id: s.id,
                timeMs: s.time_ms,
                scramble: s.scramble,
                penalty: s.penalty,
                createdAt: s.created_at
            }));
            if (!statsView.classList.contains('hidden')) {
                renderStatsPage();
            }
        } else {
            isServerOffline = true;
            if (!statsView.classList.contains('hidden')) renderStatsPage();
        }
    } catch (err) {
        isServerOffline = true;
        if (!statsView.classList.contains('hidden')) renderStatsPage();
    }
}

// Carica subito i tempi salvati se l'utente è già loggato
loadUserSolves();


// =========================================================
// 7. WCA EVENTS & SPEEDCUBING RESOURCE HUB
// =========================================================
const navWca = document.getElementById('nav-wca');
const wcaView = document.getElementById('wca-view');
const wcaCompetitionsGrid = document.getElementById('wca-competitions-grid');
const wcaEventsCount = document.getElementById('wca-events-count');
const wcaFilterButtons = document.querySelectorAll('.wca-filter-btn');

let currentWcaRegion = 'global';
let wcaCompetitions = [];
let markedCompetitions = JSON.parse(localStorage.getItem('cubeflow_marked_wca')) || [];

// Dati di fallback nel caso l'API esterna WCA non risponda
const FALLBACK_WCA_EVENTS = [
    {
        id: 'ItalianChampionship2026',
        name: 'Italian Championship 2026',
        city: 'Milan',
        country_iso2: 'IT',
        start_date: '2026-12-12',
        end_date: '2026-12-14',
        event_ids: ['333', '222', '444', '333oh', 'pyram'],
        url: 'https://www.worldcubeassociation.org/competitions'
    },
    {
        id: 'ModenaWinterOpen2026',
        name: 'Modena Winter Open 2026',
        city: 'Modena',
        country_iso2: 'IT',
        start_date: '2026-12-19',
        end_date: '2026-12-20',
        event_ids: ['333', '222', '333oh', 'skewb'],
        url: 'https://www.worldcubeassociation.org/competitions'
    },
    {
        id: 'EuropeanCubingOpen2027',
        name: 'European Cubing Open 2027',
        city: 'Paris',
        country_iso2: 'FR',
        start_date: '2027-01-16',
        end_date: '2027-01-18',
        event_ids: ['333', '222', '444', '555', '333bld'],
        url: 'https://www.worldcubeassociation.org/competitions'
    },
    {
        id: 'LondonWinterCube2027',
        name: 'London Winter Cube 2027',
        city: 'London',
        country_iso2: 'GB',
        start_date: '2027-01-23',
        end_date: '2027-01-24',
        event_ids: ['333', '222', '333oh', 'clock'],
        url: 'https://www.worldcubeassociation.org/competitions'
    }
];



// Scarica gare ufficiali dall'API pubblica della World Cube Association
async function fetchWcaCompetitions() {
    wcaEventsCount.textContent = 'Loading...';
    try {
        const today = new Date().toISOString().split('T')[0];
        const res = await fetch(`https://www.worldcubeassociation.org/api/v0/competitions?start=${today}&per_page=25`);
        if (!res.ok) throw new Error('WCA API error');
        const data = await res.json();
        wcaCompetitions = data.length > 0 ? data : FALLBACK_WCA_EVENTS;
    } catch (err) {
        console.warn('Using fallback WCA events:', err);
        wcaCompetitions = FALLBACK_WCA_EVENTS;
    }
    renderWcaCompetitions();
}

// Gestione filtro rapido Global / Italy
wcaFilterButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        wcaFilterButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentWcaRegion = btn.dataset.region;
        renderWcaCompetitions();
    });
});

// Funzione Mark / Marked per salvare le gare di interesse (localStorage + DB)
async function toggleMarkCompetition(compId) {
    if (markedCompetitions.includes(compId)) {
        markedCompetitions = markedCompetitions.filter(id => id !== compId);
    } else {
        markedCompetitions.push(compId);
    }
    localStorage.setItem('cubeflow_marked_wca', JSON.stringify(markedCompetitions));
    renderWcaCompetitions();

    // Se l'utente è loggato, sincronizza la gara anche nel database SQLite
    if (currentUser) {
        const comp = wcaCompetitions.find(c => c.id === compId) || {};
        try {
            await fetch(`${API_BASE}/users/${currentUser.id}/marked`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    comp_id: compId,
                    comp_name: comp.name || compId,
                    start_date: comp.start_date || ''
                })
            });
        } catch (err) {
            console.error('Failed to sync marked competition with backend:', err);
        }
    }
}

// Renderizza le card delle gare WCA
function renderWcaCompetitions() {
    const filtered = currentWcaRegion === 'italy'
        ? wcaCompetitions.filter(c => c.country_iso2 === 'IT')
        : wcaCompetitions;

    const displayed = filtered.slice(0, 6);
    wcaEventsCount.textContent = `${displayed.length} shown`;

    if (displayed.length === 0) {
        wcaCompetitionsGrid.innerHTML = `
            <p class="empty-msg">No upcoming Italian competitions found in the current feed. Check Cubing Italy below!</p>
        `;
        return;
    }

    wcaCompetitionsGrid.innerHTML = displayed.map(comp => {
        const isMarked = markedCompetitions.includes(comp.id);
        const eventsChips = (comp.event_ids || ['333'])
            .slice(0, 5)
            .map(ev => `<span class="event-chip">${ev}</span>`)
            .join('');

        return `
            <div class="comp-card ${isMarked ? 'marked' : ''}">
                <div>
                    <div class="comp-header">
                        <span class="comp-region-pill">${comp.country_iso2} • ${comp.city}</span>
                    </div>
                    <h4 class="comp-title">${comp.name}</h4>
                </div>

                <div class="comp-meta">
                    <span>📅 ${comp.start_date} → ${comp.end_date}</span>
                    <div class="comp-events-tags">${eventsChips}</div>
                </div>

                <div class="comp-actions">
                    <a href="${comp.url}" target="_blank" rel="noopener noreferrer" class="btn-wca-link">View on WCA ↗</a>
                    <button class="btn-mark ${isMarked ? 'marked' : ''}" onclick="toggleMarkCompetition('${comp.id}')">
                        ${isMarked ? '✓ Marked' : 'Mark'}
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

// =========================================================
// 8. AI COACH CHATBOT (BILINGUAL EN/IT + FAQ + DB STATS)
// =========================================================
const navCoach = document.getElementById('nav-coach');
const coachView = document.getElementById('coach-view');
const coachMessages = document.getElementById('coach-messages');
const coachQuickActions = document.getElementById('coach-quick-actions');
const coachForm = document.getElementById('coach-form');
const coachInput = document.getElementById('coach-input');
const coachPrivacyNote = document.getElementById('coach-privacy-note');

let coachLang = 'en'; // english default
let coachInitialized = false;
let coachHistory = JSON.parse(localStorage.getItem('cubeflow_coach_history')) || [];

function saveCoachState() {
    localStorage.setItem('cubeflow_coach_lang', coachLang);
    localStorage.setItem('cubeflow_coach_history', JSON.stringify(coachHistory));
}

// 1. Cambio pagina unificato tra tutte e 4 le schede della navbar
function switchMainView(targetNav, targetView) {
    [navTimer, navStats, navWca, navCoach].forEach(n => n.classList.remove('active'));
    [timerView, statsView, wcaView, coachView].forEach(v => v.classList.add('hidden'));
    targetNav.classList.add('active');
    targetView.classList.remove('hidden');
}

navTimer.addEventListener('click', (e) => {
    e.preventDefault();
    switchMainView(navTimer, timerView);
});

navStats.addEventListener('click', (e) => {
    e.preventDefault();
    switchMainView(navStats, statsView);
    renderStatsPage();
});

navWca.addEventListener('click', (e) => {
    e.preventDefault();
    switchMainView(navWca, wcaView);
    if (wcaCompetitions.length === 0) fetchWcaCompetitions();
    else renderWcaCompetitions();
});

navCoach.addEventListener('click', (e) => {
    e.preventDefault();
    switchMainView(navCoach, coachView);
    if (!coachInitialized) {
        initCoachChat();
    }
});

// 2. Genera i pulsanti rapidi (Lingua, FAQ App, FAQ Risorse, Stats DB)
function renderCoachQuickButtons() {
    if (coachLang === 'en') {
        coachInput.placeholder = 'Ask a question about the app or speedcubing...';
        document.getElementById('btn-coach-send').textContent = 'Send';
        coachPrivacyNote.textContent = '🔒 Privacy notice: Do not share sensitive personal information (such as passwords, email addresses, or private data) in the chat.';

        coachQuickActions.innerHTML = `
            <button type="button" class="quick-btn lang-btn" data-lang="it">🇮🇹 Passa all'Italiano</button>
            <button type="button" class="quick-btn" data-action="faq_app">❓ FAQ: How the App Works</button>
            <button type="button" class="quick-btn" data-action="faq_resources">📚 FAQ: Where to Find Resources</button>
            <button type="button" class="quick-btn" data-action="stats">📊 Analyze My DB Stats</button>
            <button type="button" class="quick-btn reset-btn" data-reset="true">↻ Reset Chat</button>
        `;
    } else {
        coachInput.placeholder = 'Fai una domanda sull\'app o sullo speedcubing...';
        document.getElementById('btn-coach-send').textContent = 'Invia';
        coachPrivacyNote.textContent = '🔒 Avviso privacy: Non condividere informazioni personali sensibili (come password, indirizzi email o dati privati) nella chat.';

        coachQuickActions.innerHTML = `
            <button type="button" class="quick-btn lang-btn" data-lang="en">🇬🇧 Switch to English</button>
            <button type="button" class="quick-btn" data-action="faq_app">❓ FAQ: Come funziona l'App</button>
            <button type="button" class="quick-btn" data-action="faq_resources">📚 FAQ: Dove trovare le risorse</button>
            <button type="button" class="quick-btn" data-action="stats">📊 Analizza i miei tempi (DB)</button>
            <button type="button" class="quick-btn reset-btn" data-reset="true">↻ Azzera Chat</button>
        `;
    }

    coachQuickActions.querySelectorAll('.quick-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.dataset.reset) {
            resetCoachChat();
        } else if (btn.dataset.lang) {
            coachLang = btn.dataset.lang;
                saveCoachState();
                renderCoachQuickButtons();
                const langConfirm = coachLang === 'it'
                    ? '🇮🇹 Lingua impostata su Italiano! Come posso aiutarti?'
                    : '🇬🇧 Language set to English! How can I help you?';
                appendCoachMessage('bot', langConfirm);
            } else if (btn.dataset.action) {
                appendCoachMessage('user', btn.textContent);
                queryCoachBackend({ action: btn.dataset.action });
            }
        });
    });
}

// 3. Stampa un messaggio (bolla) nella finestra chat
function formatCoachMarkdown(text) {
    const escaped = text
        .replace(/&/g, '&')
        .replace(/</g, '<')
        .replace(/>/g, '>');
    return escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function appendCoachMessage(sender, text, save = true) {
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble ${sender}`;
    const senderLabel = sender === 'bot'
        ? 'CubeFlow AI Coach'
        : (coachLang === 'it' ? 'Tu' : 'You');

    bubble.innerHTML = `<span class="chat-sender">${senderLabel}</span>${formatCoachMarkdown(text)}`;
    coachMessages.appendChild(bubble);
    coachMessages.scrollTop = coachMessages.scrollHeight;

    if (save) {
        coachHistory.push({ sender, text });
        saveCoachState();
    }
}

// Risposte locali per le 2 FAQ (funzionano anche a server offline)
const OFFLINE_COACH_FAQS = {
    en: {
        faq_app:
            "🧭 **How CubeFlow Works:**\n" +
            "**1. Timer**: Hold SPACEBAR (or touch the timer) until it turns green, then release. Choose between Auto Scramble, Manual/3D Cube Input, or Free Timer. Toggle 'Practice mode' to test without saving.\n" +
            "**2. Stats**: Sign in to save solves in SQLite, view your progression chart, and apply +2 or DNF penalties.\n" +
            "You can view stats without logging in, but your data won't be saved on the server.\n" +
            "**3. Events & Links**: Browse upcoming global or Italian competitions and mark the ones you like.",
        faq_resources:
            "📚 **Where to Find Speedcubing Resources**:\n" +
            "Open the 'Events & Links' tab in the top bar to access our curated Resource Hub:\n" +
            "**• World Cube Association & Cubing Italy**: official rules and local competitions.\n" +
            "**• J Perm Alg Trainer & SpeedCubeDB**: CFOP algorithms (F2L, OLL, PLL) and fingertricks.\n" +
            "**• CubeSkills**: video tutorials by world champion Feliks Zemdegs.\n" +
            "**• csTimer**: professional web-based timer with advanced scrambles and session tools.\n" +
            "**• WCA Live & WCA YouTube:** real-time competition results, World Championship livestreams, and official finals.\n\n" +
            "🧊 **Level up your Discord server with CubeFlow Bot!**\n" +
            "Link your account and get instant shoutouts every time you beat a PB and live alerts on your marked WCA competitions. Invite it now and let the records roll! 🏆\n" +
            "Link on the Events & Links section."
    },
    it: {
        faq_app:
            "🧭 **Come funziona CubeFlow**:\n" +
            "**1. Timer**: Tieni premuta la BARRA SPAZIATRICE (o tocca il timer) finché diventa verde, poi rilascia. Puoi usare lo Scramble automatico, l'inserimento manuale/Cubo 3D o il Timer libero. Attiva 'Practice mode' per provare senza salvare.\n" +
            "**2. Stats**: Accedi per salvare i tempi nel database SQLite, vedere il grafico dei progressi e gestire penalità +2 o DNF.\n" +
            "Puoi visualizzare le statistiche anche senza fare il login ma attenzione: i tuoi dati non verranno salvati sul server.\n" +
            "**3. Events & Links**: Scopri le prossime gare mondiali o italiane e segna quelle che ti interessano.",
        faq_resources:
            "📚 **Dove trovare le risorse per imparare**:\n" +
            "Apri la scheda 'Events & Links' nella barra in alto per accedere al Resource Hub:\n" +
            "**• World Cube Association & Cubing Italy**: regolamenti ufficiali e gare in Italia/nel mondo.\n" +
            "**• J Perm Alg Trainer & SpeedCubeDB**: algoritmi CFOP (F2L, OLL, PLL) e fingertricks.\n" +
            "**• CubeSkills**: video tutorial strutturati dal campione del mondo Feliks Zemdegs.\n" +
            "**• csTimer**: timer professionale online con scramble avanzati e strumenti di sessione.\n" +
            "**• WCA Live & WCA YouTube:** risultati delle gare in tempo reale, dirette dei mondiali e finali ufficiali.\n\n" +
            "🧊 **Porta il tuo server Discord al livello successivo con CubeFlow Bot!**\n" +
            "Collega il tuo account e ricevi subito messaggi ogni volta che batti un record e avvisi sulle tue gare WCA salvate. Invitalo ora e sfida i tuoi amici! 🏆\n" +
            "Link nella sezione Events & Links."
    }
};

// 4. Chiamata al backend Python (POST /api/coach)
async function queryCoachBackend({ action = 'chat', message = '' }) {
    if (action === 'faq_app' || action === 'faq_resources') {
        const langPack = OFFLINE_COACH_FAQS[coachLang] || OFFLINE_COACH_FAQS.en;
        appendCoachMessage('bot', langPack[action]);
        return;
    }

    try {
        const res = await fetch(`${API_BASE}/coach`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                lang: coachLang,
                action: action,
                message: message,
                user_id: currentUser ? currentUser.id : null
            })
        });
        if (!res.ok) throw new Error('Coach API error');
        const data = await res.json();
        appendCoachMessage('bot', data.reply);
    } catch (err) {
        const errMsg = coachLang === 'it'
            ? '😔 Il server è offline. Per poter usare il Coach AI deve essere avviato.\n Puoi comunque usare i due pulsanti delle FAQ!'
            : '😔 Server is offline. To use AI Coach it must be activated.\n You can still use the two FAQ buttons!';
        appendCoachMessage('bot', errMsg);
    }
}

// 5. Avvio e Reset della chat
function initCoachChat() {
    coachInitialized = true;
    coachMessages.innerHTML = '';
    renderCoachQuickButtons();

    if (coachHistory.length > 0) {
        coachHistory.forEach(msg => appendCoachMessage(msg.sender, msg.text, false));
    } else {
        queryCoachBackend({ action: 'welcome' });
    }
}

function resetCoachChat() {
    coachLang = 'en';
    coachHistory = [];
    saveCoachState();
    coachMessages.innerHTML = '';
    renderCoachQuickButtons();
    queryCoachBackend({ action: 'welcome' });
}

coachForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = coachInput.value.trim();
    if (!text) return;

    appendCoachMessage('user', text);
    coachInput.value = '';
    queryCoachBackend({ action: 'chat', message: text });
});