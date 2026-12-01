"use strict";

/* =========================================================
   GENIUS IA — FRONTEND V3.0.0
   Créateur : MARUCE SOLDADO 🇬🇳
   Slogan : Le futur commence avec nous.
   Compatible avec BACKEND V2.7.0
========================================================= */

const APP_NAME = "GENIUS IA";
const APP_VERSION = "3.0.0";

const API_BASE_URL = "https://genius-ia-sand.vercel.app";

const STORAGE = {
    token: "genius_token",
    user: "genius_user",
    conversations: "genius_conversations",
    activeConversation: "genius_active_conversation"
};

/* =========================================================
   STOCKAGE ET MIGRATION DES ANCIENNES DONNÉES
========================================================= */

function readStorage(key, fallback) {
    try {
        const value = localStorage.getItem(key);
        return value ? JSON.parse(value) : fallback;
    } catch {
        return fallback;
    }
}

function getFirstStoredValue(keys, fallback = null) {
    for (const key of keys) {
        const value = localStorage.getItem(key);

        if (value !== null) {
            return value;
        }
    }

    return fallback;
}

function migrateStorage() {
    const oldToken = getFirstStoredValue([
        STORAGE.token,
        "genius_ia_token"
    ]);

    const oldUser = getFirstStoredValue([
        STORAGE.user,
        "genius_ia_user"
    ]);

    const oldActive = getFirstStoredValue([
        STORAGE.activeConversation,
        "genius_ia_active_v1"
    ]);

    if (oldToken) {
        localStorage.setItem(STORAGE.token, oldToken);
    }

    if (oldUser) {
        localStorage.setItem(STORAGE.user, oldUser);
    }

    if (oldActive) {
        localStorage.setItem(STORAGE.activeConversation, oldActive);
    }

    let conversations = readStorage(
        STORAGE.conversations,
        null
    );

    if (!Array.isArray(conversations)) {
        conversations = [];
    }

    if (conversations.length === 0) {
        const oldUserData = readStorage(
            "genius_ia_user",
            null
        );

        const userId =
            oldUserData?.id ||
            oldUserData?.user?.id ||
            "default";

        const oldConversations = readStorage(
            `genius_ia_conversations_${userId}`,
            []
        );

        if (Array.isArray(oldConversations)) {
            conversations = oldConversations;
        }
    }

    localStorage.setItem(
        STORAGE.conversations,
        JSON.stringify(conversations)
    );
}

migrateStorage();

/* =========================================================
   ÉTAT DE L'APPLICATION
========================================================= */

const state = {
    token: localStorage.getItem(STORAGE.token) || "",

    user: readStorage(STORAGE.user, null),

    conversations: readStorage(
        STORAGE.conversations,
        []
    ),

    activeConversation:
        localStorage.getItem(STORAGE.activeConversation) || null,

    messages: [],

    loading: false,

    currentPage: "home",

    isAdmin: false
};

/* =========================================================
   OUTILS
========================================================= */

function $(selector) {
    return document.querySelector(selector);
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function saveState() {
    localStorage.setItem(
        STORAGE.conversations,
        JSON.stringify(state.conversations)
    );

    if (state.activeConversation) {
        localStorage.setItem(
            STORAGE.activeConversation,
            state.activeConversation
        );
    } else {
        localStorage.removeItem(STORAGE.activeConversation);
    }
}

function saveSession() {
    if (state.token) {
        localStorage.setItem(STORAGE.token, state.token);
    }

    if (state.user) {
        localStorage.setItem(
            STORAGE.user,
            JSON.stringify(state.user)
        );
    }
}

function getHeaders(json = true) {
    const headers = {};

    if (json) {
        headers["Content-Type"] = "application/json";
    }

    if (state.token) {
        headers.Authorization = `Bearer ${state.token}`;
    }

    return headers;
}

/* =========================================================
   COMMUNICATION AVEC LE BACKEND
========================================================= */

async function apiRequest(endpoint, options = {}) {
    let response;

    try {
        response = await fetch(
            `${API_BASE_URL}${endpoint}`,
            {
                ...options,

                headers: {
                    ...getHeaders(options.body !== undefined),
                    ...(options.headers || {})
                }
            }
        );

    } catch {
        throw new Error(
            "Impossible de contacter GENIUS IA. Vérifie ta connexion Internet."
        );
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        if (
            response.status === 401 &&
            state.token &&
            !options.skipLogout
        ) {
            logout(false);
        }

        throw new Error(
            data.message ||
            data.error ||
            "Une erreur est survenue sur le serveur."
        );
    }

    return data;
}

function getUserName() {
    return (
        state.user?.full_name ||
        state.user?.name ||
        "Utilisateur"
    );
}

function getUserPhone() {
    return (
        state.user?.phone ||
        "Compte GENIUS IA"
    );
}

function isUserAdmin() {
    const role = String(
        state.user?.role ||
        state.user?.user_role ||
        ""
    ).toLowerCase();

    return (
        role === "admin" ||
        role === "administrator"
    );
}

/* =========================================================
   NOTIFICATIONS
========================================================= */

function showNotification(message, type = "success") {
    let notification = $("#geniusNotification");

    if (!notification) {
        notification = document.createElement("div");

        notification.id = "geniusNotification";

        Object.assign(notification.style, {
            position: "fixed",
            bottom: "25px",
            left: "50%",
            transform: "translateX(-50%)",
            padding: "13px 20px",
            borderRadius: "12px",
            background: "#14243b",
            color: "#fff",
            zIndex: "99999",
            fontSize: "14px",
            maxWidth: "90%",
            textAlign: "center",
            boxShadow: "0 8px 30px rgba(0,0,0,.3)"
        });

        document.body.appendChild(notification);
    }

    notification.textContent = message;

    notification.style.border =
        type === "error"
            ? "1px solid #ff5252"
            : "1px solid #2585ff";

    notification.style.display = "block";

    clearTimeout(notification.timer);

    notification.timer = setTimeout(() => {
        notification.style.display = "none";
    }, 3500);
}

/* =========================================================
   AFFICHAGE DES ÉCRANS
========================================================= */

function showAuthentication() {
    const auth = $("#authScreen");
    const app = $("#mainApp");

    if (auth) auth.hidden = false;
    if (app) app.hidden = true;
}

function showApplication() {
    const auth = $("#authScreen");
    const app = $("#mainApp");

    if (auth) auth.hidden = true;
    if (app) app.hidden = false;

    updateProfileDisplay();

    renderConversationList();
    renderMessages();

    showPage("home");
}

/* =========================================================
   FORMULAIRES DE CONNEXION ET INSCRIPTION
========================================================= */

function showLoginForm() {
    const loginForm = $("#loginForm");
    const registerForm = $("#registerForm");

    if (loginForm) loginForm.hidden = false;
    if (registerForm) registerForm.hidden = true;

    $("#loginTab")?.classList.add("active");
    $("#registerTab")?.classList.remove("active");
}

function showRegisterForm() {
    const loginForm = $("#loginForm");
    const registerForm = $("#registerForm");

    if (loginForm) loginForm.hidden = true;
    if (registerForm) registerForm.hidden = false;

    $("#loginTab")?.classList.remove("active");
    $("#registerTab")?.classList.add("active");
}

/* =========================================================
   INSCRIPTION
========================================================= */

async function register(name, country, phone, password) {
    try {
        const data = await apiRequest(
            "/api/auth/register",
            {
                method: "POST",

                body: JSON.stringify({
                    full_name: name,
                    country,
                    phone,
                    password
                })
            }
        );

        if (data.token) {
            state.token = data.token;

            state.user =
                data.user ||
                data.profile ||
                null;

            saveSession();

            await loadProfile();
            await loadConversations();

            showApplication();

            showNotification(
                "Bienvenue dans GENIUS IA !"
            );

        } else {
            showNotification(
                "Compte créé. Connecte-toi maintenant."
            );

            showLoginForm();

            const loginPhone = $("#loginPhone");

            if (loginPhone) {
                loginPhone.value = phone;
            }
        }

        return data;

    } catch (error) {
        showNotification(error.message, "error");
        throw error;
    }
}

/* =========================================================
   CONNEXION
========================================================= */

async function login(phone, password) {
    try {
        const data = await apiRequest(
            "/api/auth/login",
            {
                method: "POST",

                body: JSON.stringify({
                    phone,
                    password
                })
            }
        );

        state.token = data.token || "";

        state.user =
            data.user ||
            data.profile ||
            null;

        if (!state.token) {
            throw new Error(
                "Le serveur n'a pas fourni de jeton de connexion."
            );
        }

        saveSession();

        await loadProfile();
        await loadConversations();

        showApplication();

        showNotification(
            "Connexion réussie. Bienvenue !"
        );

        return data;

    } catch (error) {
        showNotification(error.message, "error");
        throw error;
    }
}

/* =========================================================
   DÉCONNEXION
========================================================= */

function logout(notify = true) {
    state.token = "";
    state.user = null;
    state.messages = [];
    state.activeConversation = null;
    state.loading = false;
    state.isAdmin = false;

    localStorage.removeItem(STORAGE.token);
    localStorage.removeItem(STORAGE.user);
    localStorage.removeItem(STORAGE.activeConversation);

    if (notify) {
        showNotification("Déconnexion réussie.");
    }

    showAuthentication();
}

/* =========================================================
   PROFIL
========================================================= */

async function loadProfile() {
    if (!state.token) return;

    try {
        const data = await apiRequest("/api/auth/me");

        state.user =
            data.user ||
            data.profile ||
            data;

        state.isAdmin = isUserAdmin();

        saveSession();

        updateProfileDisplay();
        updateAdminNavigation();

        const profileName = $("#profileName");
        const profileCountry = $("#profileCountry");

        if (profileName) {
            profileName.value = getUserName();
        }

        if (profileCountry) {
            profileCountry.value =
                state.user?.country || "";
        }

    } catch (error) {
        console.error(
            "Chargement du profil :",
            error.message
        );
    }
}

function updateProfileDisplay() {
    const name = getUserName();
    const phone = getUserPhone();

    const userName = $("#userName");
    const userPhone = $("#userPhone");
    const userAvatar = $("#userAvatar");

    if (userName) {
        userName.textContent = name;
    }

    if (userPhone) {
        userPhone.textContent = phone;
    }

    if (userAvatar) {
        userAvatar.textContent =
            name.charAt(0).toUpperCase();
    }

    const profileName = $("#profileName");

    if (profileName && !profileName.value) {
        profileName.value = name;
    }
}

/* =========================================================
   MODIFICATION DU PROFIL
========================================================= */

async function saveProfile() {
    const name = $("#profileName")?.value.trim();
    const country = $("#profileCountry")?.value.trim();

    const message = $("#profileMessage");

    if (!name || !country) {
        if (message) {
            message.textContent =
                "Remplis tous les champs.";
        }

        showNotification(
            "Remplis tous les champs.",
            "error"
        );

        return;
    }

    try {
        const data = await apiRequest(
            "/api/profile",
            {
                method: "PUT",

                body: JSON.stringify({
                    full_name: name,
                    country
                })
            }
        );

        state.user =
            data.user ||
            data.profile ||
            {
                ...state.user,
                full_name: name,
                country
            };

        saveSession();

        updateProfileDisplay();

        if (message) {
            message.textContent =
                "Profil mis à jour avec succès.";
        }

        showNotification("Profil mis à jour !");

    } catch (error) {
        if (message) {
            message.textContent = error.message;
        }

        showNotification(error.message, "error");
    }
}

/* =========================================================
   CHANGEMENT DU MOT DE PASSE
========================================================= */

async function changePassword() {
    const currentPassword =
        $("#currentPassword")?.value;

    const newPassword =
        $("#newPassword")?.value;

    const confirmPassword =
        $("#confirmPassword")?.value;

    const message = $("#passwordMessage");

    if (
        !currentPassword ||
        !newPassword ||
        !confirmPassword
    ) {
        showNotification(
            "Remplis tous les champs.",
            "error"
        );

        return;
    }

    if (newPassword.length < 8) {
        showNotification(
            "Le nouveau mot de passe doit contenir au moins 8 caractères.",
            "error"
        );

        return;
    }

    if (newPassword !== confirmPassword) {
        showNotification(
            "Les deux nouveaux mots de passe ne correspondent pas.",
            "error"
        );

        return;
    }

    try {
        await apiRequest(
            "/api/auth/password",
            {
                method: "PUT",

                body: JSON.stringify({
                    current_password: currentPassword,
                    new_password: newPassword,
                    currentPassword,
                    newPassword
                })
            }
        );

        $("#currentPassword").value = "";
        $("#newPassword").value = "";
        $("#confirmPassword").value = "";

        if (message) {
            message.textContent =
                "Mot de passe modifié avec succès.";
        }

        showNotification(
            "Mot de passe modifié !"
        );

    } catch (error) {
        if (message) {
            message.textContent = error.message;
        }

        showNotification(error.message, "error");
    }
}

/* =========================================================
   NORMALISATION DES CONVERSATIONS
========================================================= */

function normalizeConversation(conversation) {
    const messages = Array.isArray(conversation.messages)
        ? conversation.messages
        : [];

    return {
        ...conversation,

        id: String(
            conversation.id ||
            `local-${Date.now()}-${Math.random()}`
        ),

        title:
            conversation.title ||
            "Nouvelle conversation",

        messages,

        created_at:
            conversation.created_at ||
            new Date().toISOString(),

        updated_at:
            conversation.updated_at ||
            conversation.created_at ||
            null,

        isDraft:
            Boolean(conversation.isDraft)
    };
}

/* =========================================================
   SYNCHRONISATION AVEC SUPABASE
========================================================= */

async function loadConversations() {
    if (!state.token) return;

    try {
        const data = await apiRequest(
            "/api/conversations"
        );

        const remoteConversations =
            data.conversations ||
            data.data?.conversations ||
            [];

        if (!Array.isArray(remoteConversations)) {
            return;
        }

        const remote = remoteConversations.map(
            conversation => normalizeConversation(conversation)
        );

        const remoteIds = new Set(
            remote.map(conversation => conversation.id)
        );

        /*
         * On conserve les conversations locales absentes
         * du serveur, notamment les brouillons et anciens historiques.
         */

        const localArchives = state.conversations
            .filter(conversation => {
                return (
                    !remoteIds.has(String(conversation.id)) &&
                    (
                        conversation.isDraft ||
                        conversation.isLocalArchive ||
                        String(conversation.id).startsWith("draft-") ||
                        String(conversation.id).startsWith("local-")
                    )
                );
            })
            .map(conversation => ({
                ...conversation,
                isDraft: true,
                isLocalArchive: true
            }));

        state.conversations = [
            ...remote,
            ...localArchives
        ];

        const activeExists = state.conversations.some(
            conversation =>
                conversation.id === state.activeConversation
        );

        if (!activeExists) {
            state.activeConversation = null;
            state.messages = [];
        }

        saveState();

        renderConversationList();

    } catch (error) {
        console.error(
            "Synchronisation des conversations :",
            error.message
        );
    }
}

/* =========================================================
   CONVERSATION ACTIVE
========================================================= */

function getActiveConversation() {
    return state.conversations.find(
        conversation =>
            conversation.id === state.activeConversation
    ) || null;
}

/* =========================================================
   CRÉATION D'UNE CONVERSATION
========================================================= */

function createConversation() {
    const conversation = {
        id: `draft-${Date.now()}`,

        title: "Nouvelle conversation",

        messages: [],

        created_at: new Date().toISOString(),

        isDraft: true
    };

    state.conversations.unshift(conversation);

    state.activeConversation = conversation.id;

    state.messages = [];

    saveState();

    renderConversationList();
    renderMessages();

    showPage("chat");

    return conversation;
}

/* =========================================================
   OUVERTURE D'UNE CONVERSATION
========================================================= */

async function openConversation(id) {
    const conversation = state.conversations.find(
        item => String(item.id) === String(id)
    );

    if (!conversation) return;

    state.activeConversation = conversation.id;

    state.messages = Array.isArray(conversation.messages)
        ? [...conversation.messages]
        : [];

    saveState();

    renderConversationList();
    renderMessages();

    showPage("chat");

    if (
        conversation.isDraft ||
        conversation.isLocalArchive ||
        String(id).startsWith("draft-") ||
        String(id).startsWith("local-")
    ) {
        return;
    }

    try {
        const data = await apiRequest(
            `/api/conversations/${encodeURIComponent(id)}/messages`
        );

        if (Array.isArray(data.messages)) {
            state.messages = data.messages.map(message => ({
                role: message.role || "assistant",
                content:
                    message.content ||
                    message.message ||
                    ""
            }));

            conversation.messages = state.messages;

            saveState();

            renderMessages();
        }

    } catch (error) {
        console.warn(
            "Chargement des messages :",
            error.message
        );
    }
}

/* =========================================================
   AFFICHAGE DE L'HISTORIQUE
========================================================= */

function renderConversationList() {
    const container = $("#historyList");

    if (!container) return;

    if (state.conversations.length === 0) {
        container.innerHTML = `
            <p class="empty-history">
                Aucune conversation pour le moment.
            </p>
        `;

        return;
    }

    container.innerHTML = state.conversations.map(
        conversation => `
            <div class="history-item">
                <button
                    type="button"
                    class="conversation-item ${
                        conversation.id === state.activeConversation
                            ? "active"
                            : ""
                    }"
                    data-conversation-id="${escapeHTML(conversation.id)}"
                >
                    ${escapeHTML(conversation.title)}
                </button>

                <button
                    type="button"
                    class="delete-conversation"
                    data-delete-id="${escapeHTML(conversation.id)}"
                    aria-label="Supprimer la conversation"
                    title="Supprimer"
                >
                    ×
                </button>
            </div>
        `
    ).join("");

    container.querySelectorAll(
        "[data-conversation-id]"
    ).forEach(button => {
        button.addEventListener("click", () => {
            openConversation(
                button.dataset.conversationId
            );
        });
    });

    container.querySelectorAll(
        "[data-delete-id]"
    ).forEach(button => {
        button.addEventListener("click", () => {
            deleteConversation(
                button.dataset.deleteId
            );
        });
    });
}

/* =========================================================
   TITRE AUTOMATIQUE
========================================================= */

function updateConversationTitle(conversation) {
    if (
        !conversation ||
        !Array.isArray(conversation.messages) ||
        conversation.messages.length === 0
    ) {
        return;
    }

    const firstMessage = conversation.messages.find(
        message => message.role === "user"
    );

    if (!firstMessage) return;

    conversation.title =
        String(firstMessage.content || "").slice(0, 45) ||
        "Nouvelle conversation";

    saveState();

    renderConversationList();
}

/* =========================================================
   SUPPRESSION D'UNE CONVERSATION
========================================================= */

async function deleteConversation(id) {
    const confirmed = window.confirm(
        "Veux-tu vraiment supprimer cette conversation ?"
    );

    if (!confirmed) return;

    const conversation = state.conversations.find(
        item => String(item.id) === String(id)
    );

    try {
        if (
            conversation &&
            !conversation.isDraft &&
            !conversation.isLocalArchive &&
            !String(id).startsWith("local-") &&
            !String(id).startsWith("draft-")
        ) {
            await apiRequest(
                `/api/conversations/${encodeURIComponent(id)}`,
                {
                    method: "DELETE"
                }
            );
        }

        state.conversations = state.conversations.filter(
            item => String(item.id) !== String(id)
        );

        if (
            String(state.activeConversation) === String(id)
        ) {
            state.activeConversation = null;
            state.messages = [];
        }

        saveState();

        renderConversationList();
        renderMessages();

        showNotification(
            "Conversation supprimée."
        );

    } catch (error) {
        showNotification(error.message, "error");
    }
}

/* =========================================================
   RECHERCHE DANS L'HISTORIQUE
========================================================= */

function searchConversations(query) {
    const search = String(query || "")
        .toLowerCase()
        .trim();

    if (!search) {
        return state.conversations;
    }

    return state.conversations.filter(conversation => {
        const titleMatch = String(
            conversation.title || ""
        ).toLowerCase().includes(search);

        const messageMatch = (
            conversation.messages || []
        ).some(message =>
            String(message.content || "")
                .toLowerCase()
                .includes(search)
        );

        return titleMatch || messageMatch;
    });
}

function filterConversationList(query) {
    const container = $("#historyList");

    if (!container) return;

    const results = searchConversations(query);

    if (results.length === 0) {
        container.innerHTML = `
            <p class="empty-history">
                Aucun résultat trouvé.
            </p>
        `;

        return;
    }

    container.innerHTML = results.map(
        conversation => `
            <div class="history-item">
                <button
                    type="button"
                    class="conversation-item ${
                        conversation.id === state.activeConversation
                            ? "active"
                            : ""
                    }"
                    data-conversation-id="${escapeHTML(conversation.id)}"
                >
                    ${escapeHTML(conversation.title)}
                </button>

                <button
                    type="button"
                    class="delete-conversation"
                    data-delete-id="${escapeHTML(conversation.id)}"
                    aria-label="Supprimer la conversation"
                >
                    ×
                </button>
            </div>
        `
    ).join("");

    container.querySelectorAll(
        "[data-conversation-id]"
    ).forEach(button => {
        button.addEventListener("click", () => {
            openConversation(button.dataset.conversationId);
        });
    });

    container.querySelectorAll(
        "[data-delete-id]"
    ).forEach(button => {
        button.addEventListener("click", () => {
            deleteConversation(button.dataset.deleteId);
        });
    });
}

/* =========================================================
   AFFICHAGE DES MESSAGES
========================================================= */

function renderMessages() {
    const container = $("#messages");

    if (!container) return;

    container.innerHTML = "";

    if (state.messages.length === 0) {
        container.innerHTML = `
            <div class="assistant-message">
                <div class="message-avatar">G</div>

                <div class="message-content">
                    <strong>GENIUS IA</strong>

                    <p>
                        Bonjour ! Je suis GENIUS IA.
                        Comment puis-je vous aider aujourd'hui ?
                    </p>
                </div>
            </div>
        `;

        return;
    }

    state.messages.forEach((message, index) => {
        displayMessage(
            message.role,
            message.content,
            index
        );
    });

    container.scrollTop = container.scrollHeight;
}

/* =========================================================
   AFFICHAGE D'UN MESSAGE
========================================================= */

function displayMessage(role, content, index = null) {
    const container = $("#messages");

    if (!container) return;

    const message = document.createElement("div");

    message.className =
        role === "user"
            ? "user-message"
            : "assistant-message";

    const formatted = escapeHTML(content)
        .replace(/\n/g, "<br>");

    if (role === "user") {
        message.innerHTML = `
            <div class="message-content">
                <p>${formatted}</p>
            </div>
        `;

    } else {
        message.innerHTML = `
            <div class="message-avatar">G</div>

            <div class="message-content">
                <strong>GENIUS IA</strong>

                <p>${formatted}</p>

                <div class="message-actions">
                    <button
                        type="button"
                        class="copy-answer"
                    >
                        Copier
                    </button>
                </div>
            </div>
        `;

        const copyButton = message.querySelector(
            ".copy-answer"
        );

        copyButton?.addEventListener(
            "click",
            async () => {
                try {
                    await navigator.clipboard.writeText(
                        String(content)
                    );

                    showNotification("Réponse copiée !");

                } catch {
                    showNotification(
                        "Impossible de copier la réponse.",
                        "error"
                    );
                }
            }
        );
    }

    container.appendChild(message);

    container.scrollTop = container.scrollHeight;
}

/* =========================================================
   INDICATEUR DE RÉFLEXION
========================================================= */

function showThinking() {
    const container = $("#messages");

    if (!container) return;

    removeThinking();

    const thinking = document.createElement("div");

    thinking.id = "geniusThinking";

    thinking.className = "assistant-message";

    thinking.innerHTML = `
        <div class="message-avatar">G</div>

        <div class="message-content">
            <strong>GENIUS IA</strong>

            <p class="thinking-dots">
                GENIUS IA réfléchit
                <span>●</span>
                <span>●</span>
                <span>●</span>
            </p>
        </div>
    `;

    container.appendChild(thinking);

    container.scrollTop = container.scrollHeight;
}

function removeThinking() {
    $("#geniusThinking")?.remove();
}

/* =========================================================
   ENVOI AU BACKEND
========================================================= */

async function askGeniusAI(message, conversationId) {
    return await apiRequest(
        "/api/chat",
        {
            method: "POST",

            body: JSON.stringify({
                message,
                conversation_id: conversationId
            })
        }
    );
}

/* =========================================================
   ENVOI D'UN MESSAGE
========================================================= */

async function sendMessage() {
    if (state.loading) return;

    const input = $("#userInput");

    if (!input) return;

    const message = input.value.trim();

    if (!message) return;

    if (!state.token) {
        showNotification(
            "Connecte-toi pour utiliser GENIUS IA.",
            "error"
        );

        showAuthentication();

        return;
    }

    let conversation = getActiveConversation();

    if (!conversation) {
        conversation = createConversation();
    }

    /*
     * Les anciennes conversations locales ne sont pas
     * nécessairement enregistrées sur le serveur.
     * On crée donc une nouvelle conversation distante.
     */

    if (conversation.isLocalArchive) {
        conversation = createConversation();
    }

    state.loading = true;

    input.value = "";
    input.disabled = true;

    const sendButton = $("#sendButton");

    if (sendButton) {
        sendButton.disabled = true;
    }

    state.messages.push({
        role: "user",
        content: message
    });

    conversation.messages = state.messages;

    updateConversationTitle(conversation);

    saveState();

    renderMessages();

    showPage("chat");

    showThinking();

    try {
        const conversationId = conversation.isDraft
            ? null
            : conversation.id;

        const data = await askGeniusAI(
            message,
            conversationId
        );

        removeThinking();

        const answer =
            data.reply ||
            data.response ||
            data.answer ||
            data.message;

        if (
            !answer ||
            typeof answer !== "string"
        ) {
            throw new Error(
                data.error ||
                "GENIUS IA n'a pas fourni de réponse."
            );
        }

        const serverConversationId =
            data.conversation_id ||
            data.conversation?.id ||
            data.data?.conversation_id;

        if (serverConversationId) {
            conversation.id = String(
                serverConversationId
            );

            conversation.isDraft = false;

            state.activeConversation = conversation.id;
        }

        state.messages.push({
            role: "assistant",
            content: answer
        });

        conversation.messages = state.messages;

        updateConversationTitle(conversation);

        saveState();

        renderMessages();
        renderConversationList();

    } catch (error) {
        removeThinking();

        showNotification(
            error.message,
            "error"
        );

    } finally {
        state.loading = false;

        input.disabled = false;

        if (sendButton) {
            sendButton.disabled = false;
        }

        input.focus();
    }
}

/* =========================================================
   NOUVELLE CONVERSATION
========================================================= */

function newChat() {
    if (state.loading) return;

    createConversation();

    showNotification(
        "Nouvelle conversation créée."
    );
}

/* =========================================================
   NAVIGATION
========================================================= */

function showPage(page) {
    const pages = {
        home: $("#welcome"),
        chat: $("#chatArea"),
        tools: $("#toolsPage"),
        library: $("#libraryPage"),
        settings: $("#settingsPage"),
        admin: $("#adminPage")
    };

    if (page === "admin" && !isUserAdmin()) {
        showNotification(
            "Accès réservé aux administrateurs.",
            "error"
        );

        return;
    }

    Object.entries(pages).forEach(
        ([name, element]) => {
            if (!element) return;

            element.hidden = name !== page;
        }
    );

    state.currentPage = page;

    const composer = $("#composer");

    if (composer) {
        composer.hidden = ![
            "home",
            "chat"
        ].includes(page);
    }

    const historySection = $("#historySection");

    if (historySection) {
        historySection.hidden = page !== "history";
    }

    document.querySelectorAll(
        ".nav-item"
    ).forEach(button => {
        button.classList.remove("active");
    });

    const activeButtons = {
        home: "#homeButton",
        history: "#historyButton",
        tools: "#toolsButton",
        library: "#libraryButton",
        settings: "#settingsButton",
        admin: "#adminButton"
    };

    if (activeButtons[page]) {
        $(activeButtons[page])?.classList.add("active");
    }

    if (page === "library") {
        renderLibrary();
    }

    if (page === "settings") {
        loadProfile();
    }

    if (page === "history") {
        renderConversationList();
    }

    if (page === "admin") {
        loadAdminDashboard();
    }

    $("#sidebar")?.classList.remove("open");
}

/* =========================================================
   BIBLIOTHÈQUE
========================================================= */

function renderLibrary() {
    const container = $("#libraryContent");

    if (!container) return;

    if (state.conversations.length === 0) {
        container.innerHTML = `
            <p>
                Votre bibliothèque est vide.
                Commencez une conversation avec GENIUS IA.
            </p>
        `;

        return;
    }

    container.innerHTML = `
        <div class="library-grid">
            ${state.conversations.map(conversation => `
                <button
                    type="button"
                    class="library-item"
                    data-library-id="${escapeHTML(conversation.id)}"
                >
                    <strong>
                        💬 ${escapeHTML(conversation.title)}
                    </strong>

                    <small>
                        ${(conversation.messages || []).length}
                        message(s)
                    </small>
                </button>
            `).join("")}
        </div>
    `;

    container.querySelectorAll(
        "[data-library-id]"
    ).forEach(button => {
        button.addEventListener("click", () => {
            openConversation(
                button.dataset.libraryId
            );
        });
    });
}

/* =========================================================
   ADMINISTRATION
========================================================= */

function updateAdminNavigation() {
    const existingButton = $("#adminButton");

    if (!isUserAdmin()) {
        existingButton?.remove();
        return;
    }

    if (existingButton) return;

    const navigation = $(".sidebar-nav");

    if (!navigation) return;

    const button = document.createElement("button");

    button.type = "button";
    button.id = "adminButton";
    button.className = "nav-item";

    button.innerHTML = `
        <span>⚙️</span>
        <span>Administration</span>
    `;

    button.addEventListener("click", () => {
        showPage("admin");
    });

    navigation.appendChild(button);
}

async function loadAdminDashboard() {
    if (!isUserAdmin()) return;

    const container = $("#adminContent");

    if (!container) return;

    container.innerHTML = `
        <p>Chargement de l'administration...</p>
    `;

    try {
        const data = await apiRequest(
            "/api/admin/dashboard"
        );

        const totalUsers =
            data.totalUsers ??
            data.users ??
            0;

        const totalConversations =
            data.totalConversations ??
            0;

        const totalMessages =
            data.totalMessages ??
            0;

        container.innerHTML = `
            <div class="admin-stats">

                <div class="settings-card">
                    <h3>Utilisateurs</h3>

                    <strong>
                        ${escapeHTML(totalUsers)}
                    </strong>
                </div>

                <div class="settings-card">
                    <h3>Conversations</h3>

                    <strong>
                        ${escapeHTML(totalConversations)}
                    </strong>
                </div>

                <div class="settings-card">
                    <h3>Messages</h3>

                    <strong>
                        ${escapeHTML(totalMessages)}
                    </strong>
                </div>

            </div>
        `;

    } catch (error) {
        container.innerHTML = `
            <p>
                ${escapeHTML(error.message)}
            </p>
        `;
    }
}

/* =========================================================
   MENU MOBILE
========================================================= */

function toggleSidebar() {
    $("#sidebar")?.classList.toggle("open");
}

/* =========================================================
   ÉVÉNEMENTS AUTHENTIFICATION
========================================================= */

function initializeAuthEvents() {
    $("#loginTab")?.addEventListener(
        "click",
        showLoginForm
    );

    $("#registerTab")?.addEventListener(
        "click",
        showRegisterForm
    );

    $("#loginForm")?.addEventListener(
        "submit",
        async event => {
            event.preventDefault();

            const phone =
                $("#loginPhone")?.value.trim();

            const password =
                $("#loginPassword")?.value;

            if (!phone || !password) {
                showNotification(
                    "Remplis tous les champs.",
                    "error"
                );

                return;
            }

            try {
                await login(phone, password);
            } catch {
                // L'erreur est déjà affichée.
            }
        }
    );

    $("#registerForm")?.addEventListener(
        "submit",
        async event => {
            event.preventDefault();

            const name =
                $("#registerName")?.value.trim();

            const country =
                $("#registerCountry")?.value.trim();

            const phone =
                $("#registerPhone")?.value.trim();

            const password =
                $("#registerPassword")?.value;

            if (
                !name ||
                !country ||
                !phone ||
                !password
            ) {
                showNotification(
                    "Remplis tous les champs.",
                    "error"
                );

                return;
            }

            if (password.length < 8) {
                showNotification(
                    "Le mot de passe doit contenir au moins 8 caractères.",
                    "error"
                );

                return;
            }

            try {
                await register(
                    name,
                    country,
                    phone,
                    password
                );
            } catch {
                // L'erreur est déjà affichée.
            }
        }
    );
}

/* =========================================================
   ÉVÉNEMENTS CHAT
========================================================= */

function initializeChatEvents() {
    $("#sendButton")?.addEventListener(
        "click",
        sendMessage
    );

    $("#userInput")?.addEventListener(
        "keydown",
        event => {
            if (
                event.key === "Enter" &&
                !event.shiftKey
            ) {
                event.preventDefault();

                sendMessage();
            }
        }
    );

    $("#newChat")?.addEventListener(
        "click",
        newChat
    );

    document.querySelectorAll(
        "[data-prompt]"
    ).forEach(button => {
        button.addEventListener("click", () => {
            const input = $("#userInput");

            if (!input) return;

            input.value =
                button.dataset.prompt || "";

            showPage("chat");

            input.focus();
        });
    });
}

/* =========================================================
   ÉVÉNEMENTS NAVIGATION
========================================================= */

function initializeNavigationEvents() {
    $("#homeButton")?.addEventListener(
        "click",
        () => showPage("home")
    );

    $("#historyButton")?.addEventListener(
        "click",
        () => showPage("history")
    );

    $("#toolsButton")?.addEventListener(
        "click",
        () => showPage("tools")
    );

    $("#libraryButton")?.addEventListener(
        "click",
        () => showPage("library")
    );

    $("#settingsButton")?.addEventListener(
        "click",
        () => showPage("settings")
    );

    $("#profileButton")?.addEventListener(
        "click",
        () => showPage("settings")
    );

    $("#mobileMenu")?.addEventListener(
        "click",
        toggleSidebar
    );

    $("#logoutButton")?.addEventListener(
        "click",
        () => {
            const confirmed = window.confirm(
                "Veux-tu vraiment te déconnecter ?"
            );

            if (confirmed) {
                logout();
            }
        }
    );

    $("#historySearch")?.addEventListener(
        "input",
        event => {
            filterConversationList(
                event.target.value
            );
        }
    );
}

/* =========================================================
   ÉVÉNEMENTS PARAMÈTRES
========================================================= */

function initializeSettingsEvents() {
    $("#saveProfileButton")?.addEventListener(
        "click",
        saveProfile
    );

    $("#changePasswordButton")?.addEventListener(
        "click",
        changePassword
    );
}

/* =========================================================
   INITIALISATION DES ÉVÉNEMENTS
========================================================= */

function initializeEvents() {
    initializeAuthEvents();
    initializeChatEvents();
    initializeNavigationEvents();
    initializeSettingsEvents();
}

/* =========================================================
   INITIALISATION GÉNÉRALE
========================================================= */

async function initializeGenius() {
    initializeEvents();

    if (state.token) {
        showApplication();

        await loadProfile();

        await loadConversations();

        if (state.activeConversation) {
            await openConversation(
                state.activeConversation
            );
        }

    } else {
        showAuthentication();
    }

    console.log(
        `${APP_NAME} V${APP_VERSION} initialisé.`
    );

    console.log(
        "Créateur officiel : MARUCE SOLDADO 🇬🇳"
    );

    console.log(
        "Backend : V2.7.0"
    );
}

/* =========================================================
   DÉMARRAGE
========================================================= */

document.addEventListener(
    "DOMContentLoaded",
    initializeGenius
);

/* =========================================================
   FIN GENIUS IA V3.0.0
   Créateur : MARUCE SOLDADO 🇬🇳
   Le futur commence avec nous.
========================================================= */
