const GRC_MAGIC = "GRC1";
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const ITERATIONS = 310000;

const VALID_ID = "NCODEPRIV";
const VALID_PASS = "NCODE111";

function handleLogin() {
    const idInput = document.getElementById("login-id");
    const passInput = document.getElementById("login-pass");
    const errorEl = document.getElementById("login-error");
    const loginOverlay = document.getElementById("login-overlay");
    const mainApp = document.getElementById("main-app");
    
    const id = idInput.value.trim();
    const pass = passInput.value.trim();
    
    if (id === VALID_ID && pass === VALID_PASS) {
        if (errorEl) errorEl.textContent = "";
        if (loginOverlay) {
            loginOverlay.style.opacity = "0";
            loginOverlay.style.transition = "opacity 0.8s ease";
            setTimeout(() => {
                loginOverlay.style.display = "none";
                if (mainApp) mainApp.style.display = "flex";
            }, 800);
        } else {
            if (mainApp) mainApp.style.display = "flex";
        }
    } else {
        if (errorEl) {
            errorEl.textContent = "[ACCESS DENIED] INVALID CREDENTIALS";
        }
        passInput.value = "";
        passInput.focus();
    }
}

document.addEventListener("keypress", function(e) {
    if (e.key === "Enter") {
        const loginOverlay = document.getElementById("login-overlay");
        if (loginOverlay && loginOverlay.style.display !== "none") {
            const idInput = document.getElementById("login-id");
            const passInput = document.getElementById("login-pass");
            if (document.activeElement === idInput || document.activeElement === passInput) {
                handleLogin();
            }
        }
    }
});

function toggleKey() {
    const keyInput = document.getElementById("key");
    if (!keyInput) return;
    if (keyInput.type === "password") {
        keyInput.type = "text";
    } else {
        keyInput.type = "password";
    }
}

function copyOutput() {
    const output = document.getElementById("output");
    if (!output) return;
    const value = output.value;
    if (!value || value.startsWith("ERR:")) return;
    navigator.clipboard.writeText(value).then(() => {
        const btn = event.target;
        const old = btn.textContent;
        btn.textContent = "COPIED";
        setTimeout(() => btn.textContent = old, 1000);
    });
}

function downloadOutput() {
    const output = document.getElementById("output");
    if (!output) return;
    const value = output.value;
    if (!value || value.startsWith("ERR:")) return;
    const blob = new Blob([value], { type: "text/plain" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    a.href = url;
    a.download = `garuda-x_${timestamp}.grc`;
    a.click();
    window.URL.revokeObjectURL(url);
}

function arrayBufferToBase64Url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function base64UrlToArrayBuffer(base64url) {
    let base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
    while (base64.length % 4) {
        base64 += "=";
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
}

async function deriveKey(password, salt) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        enc.encode(password),
        "PBKDF2",
        false,
        ["deriveKey"]
    );
    
    return crypto.subtle.deriveKey(
        {
            name: "PBKDF2",
            salt: salt,
            iterations: ITERATIONS,
            hash: "SHA-256"
        },
        keyMaterial,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
}

async function encryptMessage() {
    const messageEl = document.getElementById("message");
    const keyEl = document.getElementById("key");
    const outputEl = document.getElementById("output");
    const integrityEl = document.getElementById("integrity");
    const statusEl = document.getElementById("status");
    
    if (!messageEl || !keyEl || !outputEl) return;
    
    const message = messageEl.value;
    const key = keyEl.value;
    
    if (message === "" || key === "") {
        outputEl.value = "ERR: EMPTY INPUT";
        if (integrityEl) integrityEl.textContent = "FAIL";
        if (statusEl) statusEl.textContent = "ERROR";
        return;
    }
    
    try {
        if (statusEl) statusEl.textContent = "PROCESSING";
        if (integrityEl) integrityEl.textContent = "---";
        
        const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
        const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
        const cryptoKey = await deriveKey(key, salt);
        
        const enc = new TextEncoder();
        const ciphertext = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv: iv },
            cryptoKey,
            enc.encode(message)
        );
        
        const ciphertextArray = new Uint8Array(ciphertext);
        const tagLength = 16;
        const actualCiphertext = ciphertextArray.slice(0, ciphertextArray.length - tagLength);
        const authTag = ciphertextArray.slice(ciphertextArray.length - tagLength);
        
        const result = [
            GRC_MAGIC,
            arrayBufferToBase64Url(salt.buffer),
            arrayBufferToBase64Url(iv.buffer),
            arrayBufferToBase64Url(authTag.buffer),
            arrayBufferToBase64Url(actualCiphertext.buffer)
        ].join("|");
        
        outputEl.value = result;
        if (integrityEl) integrityEl.textContent = "SECURED";
        if (statusEl) statusEl.textContent = "COMPLETE";
    } catch (error) {
        outputEl.value = "ERR: ENCRYPTION FAILED";
        if (integrityEl) integrityEl.textContent = "FAIL";
        if (statusEl) statusEl.textContent = "ERROR";
    }
}

async function decryptMessage() {
    const messageEl = document.getElementById("message");
    const keyEl = document.getElementById("key");
    const outputEl = document.getElementById("output");
    const integrityEl = document.getElementById("integrity");
    const statusEl = document.getElementById("status");
    
    if (!messageEl || !keyEl || !outputEl) return;
    
    const input = messageEl.value.trim();
    const key = keyEl.value;
    
    if (input === "" || key === "") {
        outputEl.value = "ERR: EMPTY INPUT";
        if (integrityEl) integrityEl.textContent = "FAIL";
        if (statusEl) statusEl.textContent = "ERROR";
        return;
    }
    
    try {
        if (statusEl) statusEl.textContent = "PROCESSING";
        if (integrityEl) integrityEl.textContent = "---";
        
        const parts = input.split("|");
        
        if (parts.length !== 5 || parts[0] !== GRC_MAGIC) {
            outputEl.value = "ERR: INVALID GRC1 FORMAT";
            if (integrityEl) integrityEl.textContent = "FAIL";
            if (statusEl) statusEl.textContent = "ERROR";
            return;
        }
        
        const salt = new Uint8Array(base64UrlToArrayBuffer(parts[1]));
        const iv = new Uint8Array(base64UrlToArrayBuffer(parts[2]));
        const authTag = new Uint8Array(base64UrlToArrayBuffer(parts[3]));
        const ciphertext = new Uint8Array(base64UrlToArrayBuffer(parts[4]));
        
        const cryptoKey = await deriveKey(key, salt);
        
        const combined = new Uint8Array(ciphertext.length + authTag.length);
        combined.set(ciphertext);
        combined.set(authTag, ciphertext.length);
        
        const decrypted = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: iv },
            cryptoKey,
            combined
        );
        
        const dec = new TextDecoder();
        outputEl.value = dec.decode(decrypted);
        if (integrityEl) integrityEl.textContent = "VERIFIED";
        if (statusEl) statusEl.textContent = "COMPLETE";
    } catch (error) {
        outputEl.value = "ERR: TAMPER DETECTED | WRONG KEY";
        if (integrityEl) integrityEl.textContent = "INVALID";
        if (statusEl) statusEl.textContent = "ERROR";
    }
}

