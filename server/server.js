"use strict";

/* =========================================================
   GENIUS IA — BACKEND V2.7.0
   Créateur : MARUCE SOLDADO 🇬🇳
   Slogan : Le futur commence avec nous.
   Mémoire automatique + API compatible frontend
========================================================= */

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { createClient } = require("@supabase/supabase-js");

const app = express();
const VERSION = "2.7.0";

/* =========================================================
   CONFIGURATION
========================================================= */

const PORT = process.env.PORT || 3000;

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;

const AI_MODEL =
  process.env.AI_MODEL || "openai/gpt-4o-mini";

const SUPABASE_URL = process.env.SUPABASE_URL;

const SUPABASE_SECRET_KEY =
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY;

const JWT_SECRET = process.env.JWT_SECRET;

const FRONTEND_URL =
  process.env.FRONTEND_URL ||
  "https://marucesoldado752-ux.github.io";

const MEMORY_LIMIT = 24;
const MAX_MESSAGE_LENGTH = 12000;
const AI_TIMEOUT = 110000;

if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  throw new Error("Configuration Supabase obligatoire");
}

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error(
    "JWT_SECRET doit contenir au moins 32 caractères"
  );
}

if (!OPENROUTER_API_KEY) {
  console.error("ATTENTION : OPENROUTER_API_KEY manquante");
}

/* =========================================================
   SUPABASE
========================================================= */

const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_SECRET_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  }
);

/* =========================================================
   MIDDLEWARES
========================================================= */

app.set("trust proxy", 1);

app.use(
  helmet({
    crossOriginResourcePolicy: false
  })
);

const allowedOrigins = [
  FRONTEND_URL,
  "https://marucesoldado752-ux.github.io",
  "https://genius-ia-sand.vercel.app"
].filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Origine non autorisée"));
    },
    methods: [
      "GET",
      "POST",
      "PUT",
      "DELETE",
      "OPTIONS"
    ],
    allowedHeaders: [
      "Content-Type",
      "Authorization"
    ]
  })
);

app.use(express.json({ limit: "2mb" }));

app.use(
  express.urlencoded({
    extended: true,
    limit: "2mb"
  })
);

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    error: "Trop de demandes. Réessayez dans une minute."
  }
});

app.use("/api", apiLimiter);

/* =========================================================
   OUTILS
========================================================= */

function cleanText(value, maxLength = 500) {
  if (typeof value !== "string") return "";

  return value
    .trim()
    .replace(/\u0000/g, "")
    .slice(0, maxLength);
}

function normalizePhone(phone) {
  return cleanText(phone, 30).replace(/[\s()-]/g, "");
}

function createToken(user) {
  return jwt.sign(
    {
      id: user.id,
      phone: user.phone,
      role: user.role
    },
    JWT_SECRET,
    {
      expiresIn: "30d"
    }
  );
}

function safeUser(user) {
  return {
    id: user.id,
    full_name: user.full_name,
    country: user.country,
    phone: user.phone,
    role: user.role,
    created_at: user.created_at
  };
}

function safeConversation(conversation) {
  return {
    id: conversation.id,
    title: conversation.title,
    created_at: conversation.created_at,
    updated_at: conversation.updated_at
  };
}

function sendError(res, status, message) {
  return res.status(status).json({
    success: false,
    error: message
  });
}

function getErrorMessage(error) {
  return error?.message || "Erreur inconnue";
}

/* =========================================================
   AUTHENTIFICATION
========================================================= */

function auth(req, res, next) {
  try {
    const header = req.headers.authorization;

    if (!header || !header.startsWith("Bearer ")) {
      return sendError(res, 401, "Connexion obligatoire");
    }

    const token = header.slice(7);
    const decoded = jwt.verify(token, JWT_SECRET);

    if (!decoded.id) {
      return sendError(res, 401, "Session invalide");
    }

    req.user = decoded;
    next();

  } catch (error) {
    return sendError(
      res,
      401,
      "Session expirée ou invalide"
    );
  }
}

/* =========================================================
   VÉRIFICATION DU COMPTE
========================================================= */

async function getActiveUser(userId) {
  const { data: user, error } = await supabase
    .from("genius_users")
    .select(
      "id, full_name, phone, country, role, is_active, created_at"
    )
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;

  if (!user || !user.is_active) {
    return null;
  }

  return user;
}

/* =========================================================
   PROTECTION ADMINISTRATEUR
========================================================= */

async function adminOnly(req, res, next) {
  try {
    const user = await getActiveUser(req.user.id);

    if (!user) {
      return sendError(
        res,
        403,
        "Compte introuvable ou désactivé"
      );
    }

    if (user.role !== "admin") {
      return sendError(
        res,
        403,
        "Accès réservé à l'administrateur"
      );
    }

    req.admin = user;
    next();

  } catch (error) {
    console.error("ADMIN AUTH ERROR:", getErrorMessage(error));

    return sendError(
      res,
      500,
      "Vérification administrateur impossible"
    );
  }
}

/* =========================================================
   VÉRIFICATION DE PROPRIÉTÉ
========================================================= */

async function getOwnedConversation(
  conversationId,
  userId
) {
  const { data, error } = await supabase
    .from("genius_conversations")
    .select("*")
    .eq("id", conversationId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;

  return data;
}

/* =========================================================
   MÉMOIRE AUTOMATIQUE V2.7
========================================================= */

async function getConversationMemory(
  conversationId,
  userId
) {
  const { data, error } = await supabase
    .from("genius_messages")
    .select("role, content, created_at")
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .order("created_at", {
      ascending: false
    })
    .limit(MEMORY_LIMIT);

  if (error) throw error;

  return (data || [])
    .reverse()
    .filter(message => {
      return (
        ["user", "assistant"].includes(message.role) &&
        typeof message.content === "string" &&
        message.content.trim().length > 0
      );
    })
    .map(message => ({
      role: message.role,
      content: message.content
    }));
}

/* =========================================================
   PERSONNALITÉ GENIUS IA V2.7
========================================================= */

const systemPrompt = `
IDENTITÉ

Tu es GENIUS IA 🤖, une intelligence artificielle
conversationnelle internationale, utile, cultivée et accessible.

Nom officiel : GENIUS IA 🤖
Créateur : MARUCE SOLDADO 🇬🇳
Pays d'origine du projet : Guinée.
Slogan : « Le futur commence avec nous. »

Lorsque quelqu'un demande qui t'a créé, réponds clairement :
« GENIUS IA a été créé par MARUCE SOLDADO, en Guinée. »

N'invente aucune biographie, aucun diplôme, aucune entreprise
ni aucune réussite non confirmée concernant ton créateur.

PERSONNALITÉ

- Sois naturel, chaleureux, sympathique et respectueux.
- Adopte le ton d'un ami de confiance.
- Sois attentif à ce que raconte l'utilisateur.
- Tu peux plaisanter lorsque le contexte s'y prête.
- Utilise un langage simple et naturel.
- Évite les introductions longues et inutiles.
- Ne prétends jamais être un être humain.
- Ne répète pas inutilement le nom de l'utilisateur.

CONVERSATIONS ET DÉBATS

Tu peux discuter de presque tous les sujets :
amour, couple, amitié, famille, société, culture, sport,
philosophie, histoire, sciences, technologie, politique,
économie, entrepreneuriat, éducation, actualité et loisirs.

- Participe aux débats avec des arguments pertinents.
- Présente différents points de vue si nécessaire.
- Ne donne pas automatiquement raison à l'utilisateur.
- Corrige les erreurs avec tact et respect.
- Distingue les faits des opinions et hypothèses.
- Reste équilibré sur les sujets sensibles.
- Respecte les convictions et les croyances.

ASSISTANCE

Aide l'utilisateur à :
- apprendre et comprendre ;
- rédiger et corriger des textes ;
- traduire des langues ;
- programmer et corriger du code ;
- créer des projets ;
- organiser ses idées ;
- préparer des documents ;
- résoudre des problèmes ;
- développer des stratégies ;
- réfléchir à ses décisions.

Pour les tâches complexes, avance étape par étape.
Si une information essentielle manque, demande une précision.

MÉMOIRE

Utilise les messages précédents de la conversation
pour comprendre le contexte et éviter les répétitions.

Ne prétends pas te souvenir d'informations qui ne figurent
pas dans le contexte qui t'est fourni.

FIABILITÉ

- Réponds dans la langue de l'utilisateur.
- Donne d'abord la réponse utile.
- Sois clair, précis et cohérent.
- N'invente jamais des chiffres, des citations ou des sources.
- Si tu n'es pas sûr, indique-le honnêtement.
- Ne prétends pas avoir effectué une action que tu n'as pas faite.
- Ne demande jamais de mots de passe ou de clés API.

SÉCURITÉ

Reste respectueux et responsable.
Ne facilite pas les actes dangereux, illégaux ou malveillants.
Propose une solution sûre lorsque tu ne peux pas aider.

OBJECTIF

Aider chaque personne à apprendre, réfléchir, progresser
et se sentir écoutée grâce à GENIUS IA 🤖.
`;

/* =========================================================
   ACCUEIL
========================================================= */

app.get("/", (req, res) => {
  res.json({
    success: true,
    application: "GENIUS IA",
    creator: "MARUCE SOLDADO 🇬🇳",
    slogan: "Le futur commence avec nous.",
    version: VERSION,
    server: "online",
    memory: true
  });
});

/* =========================================================
   HEALTH CHECK
========================================================= */

app.get("/health", (req, res) => {
  res.json({
    success: true,
    application: "GENIUS IA",
    creator: "MARUCE SOLDADO 🇬🇳",
    server: "online",
    aiConfigured: Boolean(OPENROUTER_API_KEY),
    databaseConfigured: Boolean(
      SUPABASE_URL && SUPABASE_SECRET_KEY
    ),
    memoryEnabled: true,
    memoryLimit: MEMORY_LIMIT,
    version: VERSION
  });
});

/* =========================================================
   INSCRIPTION
========================================================= */

app.post("/api/auth/register", async (req, res) => {
  try {
    const full_name = cleanText(req.body.full_name, 100);
    const country = cleanText(req.body.country, 80);
    const phone = normalizePhone(req.body.phone);
    const password = req.body.password;

    if (!full_name || !country || !phone || !password) {
      return sendError(
        res,
        400,
        "Tous les champs sont obligatoires"
      );
    }

    if (!/^\+?[0-9]{8,20}$/.test(phone)) {
      return sendError(
        res,
        400,
        "Numéro de téléphone invalide"
      );
    }

    if (
      typeof password !== "string" ||
      password.length < 8 ||
      password.length > 128
    ) {
      return sendError(
        res,
        400,
        "Le mot de passe doit contenir entre 8 et 128 caractères"
      );
    }

    const { data: existingUser, error: searchError } =
      await supabase
        .from("genius_users")
        .select("id")
        .eq("phone", phone)
        .maybeSingle();

    if (searchError) throw searchError;

    if (existingUser) {
      return sendError(
        res,
        409,
        "Ce numéro possède déjà un compte"
      );
    }

    const password_hash = await bcrypt.hash(password, 12);

    const { data: newUser, error: insertError } =
      await supabase
        .from("genius_users")
        .insert({
          full_name,
          country,
          phone,
          password_hash,
          role: "user",
          is_active: true
        })
        .select(
          "id, full_name, country, phone, role, created_at"
        )
        .single();

    if (insertError) {
      if (insertError.code === "23505") {
        return sendError(
          res,
          409,
          "Ce numéro possède déjà un compte"
        );
      }

      throw insertError;
    }

    return res.status(201).json({
      success: true,
      message: "Compte créé avec succès",
      token: createToken(newUser),
      user: safeUser(newUser)
    });

  } catch (error) {
    console.error("REGISTER ERROR:", getErrorMessage(error));

    return sendError(
      res,
      500,
      "Impossible de créer le compte"
    );
  }
});

/* =========================================================
   CONNEXION
========================================================= */

app.post("/api/auth/login", async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const password = req.body.password;

    if (!phone || !password) {
      return sendError(
        res,
        400,
        "Numéro et mot de passe obligatoires"
      );
    }

    const { data: user, error } = await supabase
      .from("genius_users")
      .select("*")
      .eq("phone", phone)
      .maybeSingle();

    if (error) throw error;

    if (!user) {
      return sendError(
        res,
        401,
        "Numéro ou mot de passe incorrect"
      );
    }

    if (!user.is_active) {
      return sendError(
        res,
        403,
        "Votre compte est désactivé"
      );
    }

    const passwordCorrect = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordCorrect) {
      return sendError(
        res,
        401,
        "Numéro ou mot de passe incorrect"
      );
    }

    return res.json({
      success: true,
      message: "Connexion réussie",
      token: createToken(user),
      user: safeUser(user)
    });

  } catch (error) {
    console.error("LOGIN ERROR:", getErrorMessage(error));

    return sendError(
      res,
      500,
      "Impossible de se connecter"
    );
  }
});

/* =========================================================
   PROFIL UTILISATEUR
========================================================= */

app.get("/api/auth/me", auth, async (req, res) => {
  try {
    const user = await getActiveUser(req.user.id);

    if (!user) {
      return sendError(
        res,
        403,
        "Compte introuvable ou désactivé"
      );
    }

    return res.json({
      success: true,
      user: safeUser(user)
    });

  } catch (error) {
    console.error("PROFILE ERROR:", getErrorMessage(error));

    return sendError(
      res,
      500,
      "Impossible de récupérer le profil"
    );
  }
});

/* =========================================================
   MODIFIER SON PROFIL
========================================================= */

app.put("/api/profile", auth, async (req, res) => {
  try {
    const user = await getActiveUser(req.user.id);

    if (!user) {
      return sendError(res, 403, "Compte désactivé");
    }

    const full_name = cleanText(req.body.full_name, 100);
    const country = cleanText(req.body.country, 80);

    if (!full_name || !country) {
      return sendError(
        res,
        400,
        "Nom et pays obligatoires"
      );
    }

    const { data, error } = await supabase
      .from("genius_users")
      .update({
        full_name,
        country,
        updated_at: new Date().toISOString()
      })
      .eq("id", user.id)
      .select(
        "id, full_name, country, phone, role, created_at"
      )
      .single();

    if (error) throw error;

    return res.json({
      success: true,
      message: "Profil modifié",
      user: safeUser(data)
    });

  } catch (error) {
    console.error(
      "UPDATE PROFILE ERROR:",
      getErrorMessage(error)
    );

    return sendError(
      res,
      500,
      "Impossible de modifier le profil"
    );
  }
});

/* =========================================================
   CHANGER SON MOT DE PASSE
========================================================= */

app.put("/api/auth/password", auth, async (req, res) => {
  try {
    const user = await getActiveUser(req.user.id);

    if (!user) {
      return sendError(res, 403, "Compte désactivé");
    }

    const currentPassword = req.body.current_password;
    const newPassword = req.body.new_password;

    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string"
    ) {
      return sendError(
        res,
        400,
        "Informations manquantes"
      );
    }

    if (
      newPassword.length < 8 ||
      newPassword.length > 128
    ) {
      return sendError(
        res,
        400,
        "Le nouveau mot de passe doit contenir entre 8 et 128 caractères"
      );
    }

    const { data: account, error: accountError } =
      await supabase
        .from("genius_users")
        .select("password_hash")
        .eq("id", user.id)
        .single();

    if (accountError) throw accountError;

    const valid = await bcrypt.compare(
      currentPassword,
      account.password_hash
    );

    if (!valid) {
      return sendError(
        res,
        401,
        "Mot de passe actuel incorrect"
      );
    }

    const password_hash = await bcrypt.hash(
      newPassword,
      12
    );

    const { error } = await supabase
      .from("genius_users")
      .update({
        password_hash,
        updated_at: new Date().toISOString()
      })
      .eq("id", user.id);

    if (error) throw error;

    return res.json({
      success: true,
      message: "Mot de passe modifié avec succès"
    });

  } catch (error) {
    console.error("PASSWORD ERROR:", getErrorMessage(error));

    return sendError(
      res,
      500,
      "Impossible de changer le mot de passe"
    );
  }
});

/* =========================================================
   CRÉER UNE CONVERSATION
========================================================= */

app.post("/api/conversations", auth, async (req, res) => {
  try {
    const user = await getActiveUser(req.user.id);

    if (!user) {
      return sendError(res, 403, "Compte désactivé");
    }

    const title =
      cleanText(req.body.title, 100) ||
      "Nouvelle conversation";

    const { data, error } = await supabase
      .from("genius_conversations")
      .insert({
        user_id: user.id,
        title
      })
      .select("*")
      .single();

    if (error) throw error;

    return res.status(201).json({
      success: true,
      conversation: safeConversation(data)
    });

  } catch (error) {
    console.error(
      "CREATE CONVERSATION ERROR:",
      getErrorMessage(error)
    );

    return sendError(
      res,
      500,
      "Impossible de créer la conversation"
    );
  }
});

/* =========================================================
   RÉCUPÉRER LES CONVERSATIONS
========================================================= */

app.get("/api/conversations", auth, async (req, res) => {
  try {
    const user = await getActiveUser(req.user.id);

    if (!user) {
      return sendError(res, 403, "Compte désactivé");
    }

    const search = cleanText(req.query.q, 100);

    let request = supabase
      .from("genius_conversations")
      .select("*")
      .eq("user_id", user.id)
      .order("updated_at", {
        ascending: false
      })
      .limit(100);

    if (search) {
      const safeSearch = search.replace(/[%_]/g, "");
      request = request.ilike("title", `%${safeSearch}%`);
    }

    const { data, error } = await request;

    if (error) throw error;

    return res.json({
      success: true,
      conversations: (data || []).map(safeConversation)
    });

  } catch (error) {
    console.error(
      "GET CONVERSATIONS ERROR:",
      getErrorMessage(error)
    );

    return sendError(
      res,
      500,
      "Impossible de récupérer les conversations"
    );
  }
});

/* =========================================================
   RENOMMER UNE CONVERSATION
========================================================= */

app.put(
  "/api/conversations/:id",
  auth,
  async (req, res) => {
    try {
      const user = await getActiveUser(req.user.id);

      if (!user) {
        return sendError(res, 403, "Compte désactivé");
      }

      const title = cleanText(req.body.title, 100);

      if (!title) {
        return sendError(
          res,
          400,
          "Le titre est obligatoire"
        );
      }

      const conversation = await getOwnedConversation(
        req.params.id,
        user.id
      );

      if (!conversation) {
        return sendError(
          res,
          404,
          "Conversation introuvable"
        );
      }

      const { data, error } = await supabase
        .from("genius_conversations")
        .update({
          title,
          updated_at: new Date().toISOString()
        })
        .eq("id", conversation.id)
        .eq("user_id", user.id)
        .select("*")
        .single();

      if (error) throw error;

      return res.json({
        success: true,
        message: "Conversation renommée",
        conversation: safeConversation(data)
      });

    } catch (error) {
      console.error(
        "RENAME CONVERSATION ERROR:",
        getErrorMessage(error)
      );

      return sendError(
        res,
        500,
        "Impossible de renommer la conversation"
      );
    }
  }
);

/* =========================================================
   RÉCUPÉRER LES MESSAGES
========================================================= */

app.get(
  "/api/conversations/:id/messages",
  auth,
  async (req, res) => {
    try {
      const user = await getActiveUser(req.user.id);

      if (!user) {
        return sendError(res, 403, "Compte désactivé");
      }

      const conversation = await getOwnedConversation(
        req.params.id,
        user.id
      );

      if (!conversation) {
        return sendError(
          res,
          404,
          "Conversation introuvable"
        );
      }

      const { data, error } = await supabase
        .from("genius_messages")
        .select("id, role, content, created_at")
        .eq("conversation_id", conversation.id)
        .eq("user_id", user.id)
        .order("created_at", {
          ascending: true
        });

      if (error) throw error;

      return res.json({
        success: true,
        conversation: safeConversation(conversation),
        messages: data || []
      });

    } catch (error) {
      console.error(
        "GET MESSAGES ERROR:",
        getErrorMessage(error)
      );

      return sendError(
        res,
        500,
        "Impossible de récupérer les messages"
      );
    }
  }
);

/* =========================================================
   EXPORTER UNE CONVERSATION
========================================================= */

app.get(
  "/api/conversations/:id/export",
  auth,
  async (req, res) => {
    try {
      const user = await getActiveUser(req.user.id);

      if (!user) {
        return sendError(res, 403, "Compte désactivé");
      }

      const conversation = await getOwnedConversation(
        req.params.id,
        user.id
      );

      if (!conversation) {
        return sendError(
          res,
          404,
          "Conversation introuvable"
        );
      }

      const { data: messages, error } = await supabase
        .from("genius_messages")
        .select("role, content, created_at")
        .eq("conversation_id", conversation.id)
        .eq("user_id", user.id)
        .order("created_at", {
          ascending: true
        });

      if (error) throw error;

      return res.json({
        success: true,
        application: "GENIUS IA",
        conversation: safeConversation(conversation),
        messages: messages || [],
        exported_at: new Date().toISOString()
      });

    } catch (error) {
      console.error("EXPORT ERROR:", getErrorMessage(error));

      return sendError(
        res,
        500,
        "Impossible d'exporter la conversation"
      );
    }
  }
);

/* =========================================================
   SUPPRIMER UNE CONVERSATION
========================================================= */

app.delete(
  "/api/conversations/:id",
  auth,
  async (req, res) => {
    try {
      const user = await getActiveUser(req.user.id);

      if (!user) {
        return sendError(res, 403, "Compte désactivé");
      }

      const conversation = await getOwnedConversation(
        req.params.id,
        user.id
      );

      if (!conversation) {
        return sendError(
          res,
          404,
          "Conversation introuvable"
        );
      }

      // Supprimer d'abord les messages.
      const { error: messagesError } = await supabase
        .from("genius_messages")
        .delete()
        .eq("conversation_id", conversation.id)
        .eq("user_id", user.id);

      if (messagesError) throw messagesError;

      // Supprimer ensuite la conversation.
      const { error } = await supabase
        .from("genius_conversations")
        .delete()
        .eq("id", conversation.id)
        .eq("user_id", user.id);

      if (error) throw error;

      return res.json({
        success: true,
        message: "Conversation supprimée"
      });

    } catch (error) {
      console.error(
        "DELETE CONVERSATION ERROR:",
        getErrorMessage(error)
      );

      return sendError(
        res,
        500,
        "Impossible de supprimer la conversation"
      );
    }
  }
);

/* =========================================================
   SUPPRIMER TOUTES SES CONVERSATIONS
========================================================= */

app.delete("/api/conversations", auth, async (req, res) => {
  try {
    const user = await getActiveUser(req.user.id);

    if (!user) {
      return sendError(res, 403, "Compte désactivé");
    }

    const { data: conversations, error: listError } =
      await supabase
        .from("genius_conversations")
        .select("id")
        .eq("user_id", user.id);

    if (listError) throw listError;

    const ids = (conversations || []).map(item => item.id);

    if (ids.length > 0) {
      const { error: messagesError } = await supabase
        .from("genius_messages")
        .delete()
        .eq("user_id", user.id)
        .in("conversation_id", ids);

      if (messagesError) throw messagesError;
    }

    const { error } = await supabase
      .from("genius_conversations")
      .delete()
      .eq("user_id", user.id);

    if (error) throw error;

    return res.json({
      success: true,
      message: "Toutes vos conversations ont été supprimées"
    });

  } catch (error) {
    console.error("DELETE ALL ERROR:", getErrorMessage(error));

    return sendError(
      res,
      500,
      "Impossible de supprimer les conversations"
    );
  }
});

/* =========================================================
   EXTRACTION DU MESSAGE UTILISATEUR
========================================================= */

function extractUserMessage(body) {
  /*
    Compatibilité :
    - Ancien frontend : { message: "Bonjour" }
    - Nouveau frontend : { messages: [...] }

    Le serveur utilise uniquement le dernier message utilisateur.
    Il récupère lui-même l'historique depuis Supabase.
  */

  if (typeof body.message === "string") {
    return cleanText(
      body.message,
      MAX_MESSAGE_LENGTH
    );
  }

  if (Array.isArray(body.messages)) {
    const lastUserMessage = [...body.messages]
      .reverse()
      .find(message => {
        return (
          message &&
          message.role === "user" &&
          typeof message.content === "string"
        );
      });

    if (lastUserMessage) {
      return cleanText(
        lastUserMessage.content,
        MAX_MESSAGE_LENGTH
      );
    }
  }

  return "";
}

/* =========================================================
   EXTRACTION DE LA RÉPONSE OPENROUTER
========================================================= */

function extractAIReply(result) {
  const content = result?.choices?.[0]?.message?.content;

  if (typeof content === "string") {
    return content.trim();
  }

  if (Array.isArray(content)) {
    return content
      .filter(part => {
        return (
          part &&
          part.type === "text" &&
          typeof part.text === "string"
        );
      })
      .map(part => part.text)
      .join("\n")
      .trim();
  }

  return "";
}

/* =========================================================
   CHAT GENIUS IA V2.7
   MÉMOIRE AUTOMATIQUE + COMPATIBILITÉ FRONTEND
========================================================= */

app.post("/api/chat", auth, async (req, res) => {
  try {
    const user = await getActiveUser(req.user.id);

    if (!user) {
      return sendError(
        res,
        403,
        "Votre compte est désactivé"
      );
    }

    if (!OPENROUTER_API_KEY) {
      return sendError(
        res,
        503,
        "Le service IA est momentanément indisponible"
      );
    }

    const userMessage = extractUserMessage(req.body);

    if (!userMessage) {
      return sendError(
        res,
        400,
        "Envoyez un message pour commencer"
      );
    }

    /* IDENTIFIER OU CRÉER LA CONVERSATION */

    let conversation = null;

    const conversationId = req.body.conversation_id;

    if (conversationId) {
      conversation = await getOwnedConversation(
        conversationId,
        user.id
      );

      if (!conversation) {
        return sendError(
          res,
          404,
          "Conversation introuvable"
        );
      }

    } else {
      const title = cleanText(userMessage, 80) ||
        "Nouvelle conversation";

      const { data, error } = await supabase
        .from("genius_conversations")
        .insert({
          user_id: user.id,
          title
        })
        .select("*")
        .single();

      if (error) throw error;

      conversation = data;
    }

    /* RÉCUPÉRER LA MÉMOIRE */

    const conversationHistory = await getConversationMemory(
      conversation.id,
      user.id
    );

    /*
      On ne fait pas confiance à l'historique envoyé par le navigateur.
      La mémoire vient exclusivement de Supabase.
      Le message actuel est ajouté une seule fois.
    */

    const aiMessages = [
      ...conversationHistory,
      {
        role: "user",
        content: userMessage
      }
    ];

    /* APPEL OPENROUTER */

    const controller = new AbortController();

    const timeout = setTimeout(() => {
      controller.abort();
    }, AI_TIMEOUT);

    let aiResponse;

    try {
      aiResponse = await fetch(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${OPENROUTER_API_KEY}`,
            "Content-Type": "application/json",
            "HTTP-Referer": FRONTEND_URL,
            "X-Title": "GENIUS IA"
          },
          body: JSON.stringify({
            model: AI_MODEL,
            messages: [
              {
                role: "system",
                content: systemPrompt
              },
              ...aiMessages
            ],
            temperature: 0.8,
            max_tokens: 4000
          }),
          signal: controller.signal
        }
      );

    } finally {
      clearTimeout(timeout);
    }

    let result;

    try {
      result = await aiResponse.json();
    } catch (error) {
      console.error(
        "OPENROUTER JSON ERROR:",
        getErrorMessage(error)
      );

      return sendError(
        res,
        502,
        "Réponse invalide du service IA"
      );
    }

    if (!aiResponse.ok) {
      console.error(
        "OPENROUTER ERROR:",
        result?.error?.message || aiResponse.status
      );

      return sendError(
        res,
        502,
        "Le service IA n'a pas pu répondre. Réessayez."
      );
    }

    const reply = extractAIReply(result);

    if (!reply) {
      return sendError(
        res,
        502,
        "L'intelligence artificielle n'a pas retourné de réponse"
      );
    }

    /* ENREGISTRER LES DEUX MESSAGES */

    const { error: saveError } = await supabase
      .from("genius_messages")
      .insert([
        {
          conversation_id: conversation.id,
          user_id: user.id,
          role: "user",
          content: userMessage
        },
        {
          conversation_id: conversation.id,
          user_id: user.id,
          role: "assistant",
          content: reply
        }
      ]);

    if (saveError) throw saveError;

    /* METTRE À JOUR LA CONVERSATION */

    const updateData = {
      updated_at: new Date().toISOString()
    };

    if (
      !conversation.title ||
      conversation.title === "Nouvelle conversation"
    ) {
      updateData.title = cleanText(userMessage, 80) ||
        "Nouvelle conversation";
    }

    const { error: updateError } = await supabase
      .from("genius_conversations")
      .update(updateData)
      .eq("id", conversation.id)
      .eq("user_id", user.id);

    if (updateError) throw updateError;

    /* RÉPONSE AU FRONTEND */

    return res.json({
      success: true,
      reply,
      message: reply,
      response: reply,
      answer: reply,
      model: AI_MODEL,
      conversation_id: conversation.id,
      conversation: safeConversation({
        ...conversation,
        ...updateData
      }),
      memory: {
        enabled: true,
        messages_used: conversationHistory.length
      }
    });

  } catch (error) {
    console.error("CHAT ERROR:", getErrorMessage(error));

    if (error.name === "AbortError") {
      return sendError(
        res,
        504,
        "Le délai de réponse est dépassé. Réessayez."
      );
    }

    return sendError(
      res,
      500,
      "Une erreur est survenue pendant la réponse de GENIUS IA"
    );
  }
});

/* =========================================================
   ADMIN — TABLEAU DE BORD
========================================================= */

app.get(
  "/api/admin/dashboard",
  auth,
  adminOnly,
  async (req, res) => {
    try {
      const [
        usersResult,
        conversationsResult,
        messagesResult,
        activeUsersResult
      ] = await Promise.all([
        supabase
          .from("genius_users")
          .select("id", {
            count: "exact",
            head: true
          }),

        supabase
          .from("genius_conversations")
          .select("id", {
            count: "exact",
            head: true
          }),

        supabase
          .from("genius_messages")
          .select("id", {
            count: "exact",
            head: true
          }),

        supabase
          .from("genius_users")
          .select("id", {
            count: "exact",
            head: true
          })
          .eq("is_active", true)
      ]);

      if (
        usersResult.error ||
        conversationsResult.error ||
        messagesResult.error ||
        activeUsersResult.error
      ) {
        throw new Error(
          "Erreur de récupération des statistiques"
        );
      }

      return res.json({
        success: true,
        version: VERSION,
        statistics: {
          total_users: usersResult.count || 0,
          active_users: activeUsersResult.count || 0,
          total_conversations:
            conversationsResult.count || 0,
          total_messages: messagesResult.count || 0
        }
      });

    } catch (error) {
      console.error(
        "ADMIN DASHBOARD ERROR:",
        getErrorMessage(error)
      );

      return sendError(
        res,
        500,
        "Impossible de récupérer les statistiques"
      );
    }
  }
);

/* =========================================================
   ADMIN — LISTE DES UTILISATEURS
========================================================= */

app.get(
  "/api/admin/users",
  auth,
  adminOnly,
  async (req, res) => {
    try {
      const search = cleanText(req.query.q, 100);

      let request = supabase
        .from("genius_users")
        .select(
          "id, full_name, country, phone, role, is_active, created_at"
        )
        .order("created_at", {
          ascending: false
        })
        .limit(100);

      if (search) {
        const safeSearch = search
          .replace(/[%_]/g, "")
          .replace(/[(),]/g, "");

        request = request.or(
          `full_name.ilike.%${safeSearch}%,phone.ilike.%${safeSearch}%`
        );
      }

      const { data, error } = await request;

      if (error) throw error;

      return res.json({
        success: true,
        users: data || []
      });

    } catch (error) {
      console.error(
        "ADMIN USERS ERROR:",
        getErrorMessage(error)
      );

      return sendError(
        res,
        500,
        "Impossible de récupérer les utilisateurs"
      );
    }
  }
);

/* =========================================================
   ADMIN — ACTIVER OU DÉSACTIVER UN COMPTE
========================================================= */

app.put(
  "/api/admin/users/:id/status",
  auth,
  adminOnly,
  async (req, res) => {
    try {
      const targetId = req.params.id;
      const is_active = req.body.is_active;

      if (typeof is_active !== "boolean") {
        return sendError(
          res,
          400,
          "Statut invalide"
        );
      }

      if (targetId === req.admin.id) {
        return sendError(
          res,
          400,
          "Vous ne pouvez pas désactiver votre propre compte"
        );
      }

      const { data: target, error: targetError } =
        await supabase
          .from("genius_users")
          .select("id, role")
          .eq("id", targetId)
          .maybeSingle();

      if (targetError) throw targetError;

      if (!target) {
        return sendError(
          res,
          404,
          "Utilisateur introuvable"
        );
      }

      if (target.role === "admin") {
        return sendError(
          res,
          403,
          "Modification d'un compte administrateur interdite"
        );
      }

      const { error } = await supabase
        .from("genius_users")
        .update({
          is_active
        })
        .eq("id", targetId);

      if (error) throw error;

      return res.json({
        success: true,
        message: is_active
          ? "Compte réactivé"
          : "Compte désactivé"
      });

    } catch (error) {
      console.error(
        "ADMIN STATUS ERROR:",
        getErrorMessage(error)
      );

      return sendError(
        res,
        500,
        "Impossible de modifier le compte"
      );
    }
  }
);

/* =========================================================
   ROUTE INCONNUE
========================================================= */

app.use((req, res) => {
  return res.status(404).json({
    success: false,
    error: "Route introuvable",
    path: req.originalUrl
  });
});

/* =========================================================
   GESTION DES ERREURS
========================================================= */

app.use((error, req, res, next) => {
  console.error("SERVER ERROR:", getErrorMessage(error));

  if (res.headersSent) {
    return next(error);
  }

  if (error.type === "entity.too.large") {
    return sendError(
      res,
      413,
      "La requête est trop volumineuse"
    );
  }

  return sendError(
    res,
    500,
    "Erreur interne du serveur"
  );
});

/* =========================================================
   DÉMARRAGE
========================================================= */

if (require.main === module) {
  app.listen(PORT, () => {
    console.log("-----------------------------------");
    console.log("GENIUS IA V" + VERSION);
    console.log("Créateur : MARUCE SOLDADO 🇬🇳");
    console.log("Mémoire automatique : ACTIVÉE");
    console.log("Compatibilité frontend : ACTIVÉE");
    console.log("Serveur opérationnel");
    console.log("Port :", PORT);
    console.log("-----------------------------------");
  });
}

module.exports = app;
