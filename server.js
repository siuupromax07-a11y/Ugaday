// server.ts
import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

// server/ai.ts
import { GoogleGenAI } from "@google/genai";

// src/shared/protocol.ts
var MAX_PLAYERS = 10;
var DEFAULT_TURN_DURATION_SEC = 45;
var DEFAULT_MAX_HINTS = 3;
var CATEGORIES = [
  { id: "mix", label: "\u0412\u0441\u0451 \u043F\u043E\u0434\u0440\u044F\u0434", description: "\u041A\u0438\u043D\u043E, \u0438\u0441\u0442\u043E\u0440\u0438\u044F, \u0438\u0433\u0440\u044B \u0438 \u043D\u0435\u043E\u0436\u0438\u0434\u0430\u043D\u043D\u044B\u0435 \u043E\u0431\u0440\u0430\u0437\u044B" },
  { id: "movies", label: "\u041A\u0438\u043D\u043E \u0438 \u0441\u0435\u0440\u0438\u0430\u043B\u044B", description: "\u041A\u0443\u043B\u044C\u0442\u043E\u0432\u044B\u0435 \u0433\u0435\u0440\u043E\u0438 \u0444\u0438\u043B\u044C\u043C\u043E\u0432, \u043C\u0443\u043B\u044C\u0442\u0444\u0438\u043B\u044C\u043C\u043E\u0432 \u0438 \u0441\u0435\u0440\u0438\u0430\u043B\u043E\u0432" },
  { id: "history", label: "\u0418\u0441\u0442\u043E\u0440\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u043B\u0438\u0447\u043D\u043E\u0441\u0442\u0438", description: "\u0423\u0447\u0451\u043D\u044B\u0435, \u043F\u0440\u0430\u0432\u0438\u0442\u0435\u043B\u0438, \u043F\u0435\u0440\u0432\u043E\u043E\u0442\u043A\u0440\u044B\u0432\u0430\u0442\u0435\u043B\u0438" },
  { id: "games_anime", label: "\u0418\u0433\u0440\u044B \u0438 \u0430\u043D\u0438\u043C\u0435", description: "\u041F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0438 \u0432\u0438\u0434\u0435\u043E\u0438\u0433\u0440, \u043C\u0430\u043D\u0433\u0438 \u0438 \u0430\u043D\u0438\u043C\u0430\u0446\u0438\u0438" },
  { id: "music_stars", label: "\u041C\u0443\u0437\u044B\u043A\u0430 \u0438 \u0437\u0432\u0451\u0437\u0434\u044B", description: "\u041C\u0443\u0437\u044B\u043A\u0430\u043D\u0442\u044B, \u0430\u0440\u0442\u0438\u0441\u0442\u044B \u0438 \u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0435 \u043F\u0435\u0440\u0441\u043E\u043D\u044B" },
  { id: "animals_objects", label: "\u0417\u0432\u0435\u0440\u0438 \u0438 \u043F\u0440\u0435\u0434\u043C\u0435\u0442\u044B", description: "\u041D\u0435\u043E\u0431\u044B\u0447\u043D\u044B\u0435 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0430, \u0436\u0438\u0432\u043E\u0442\u043D\u044B\u0435 \u0438 \u0432\u0435\u0449\u0438" }
];

// server/ai.ts
function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY \u043D\u0435 \u0437\u0430\u0434\u0430\u043D \u0432 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430\u0445 \u043E\u043A\u0440\u0443\u0436\u0435\u043D\u0438\u044F \u0441\u0435\u0440\u0432\u0435\u0440\u0430.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
function getCategoryLabel(category) {
  return CATEGORIES.find((c) => c.id === category)?.label ?? "\u0412\u0441\u0451 \u043F\u043E\u0434\u0440\u044F\u0434";
}
async function generateCharactersWithAI(count, category, excludeCharacters = []) {
  const ai = getAiClient();
  const categoryName = getCategoryLabel(category);
  const excludeNote = excludeCharacters.length > 0 ? `\u041D\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439 \u0443\u0436\u0435 \u0437\u0430\u0433\u0430\u0434\u0430\u043D\u043D\u044B\u0445 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435\u0439: ${excludeCharacters.slice(-30).join(", ")}.` : "";
  const interaction = await ai.interactions.create({
    model: "gemini-4-hydrogen",
    store: false,
    generation_config: { thinking_level: "low" },
    system_instruction: "\u0422\u044B \u0432\u0435\u0434\u0443\u0449\u0438\u0439 \u0432\u0435\u0441\u0451\u043B\u043E\u0439 \u043D\u0430\u0441\u0442\u043E\u043B\u044C\u043D\u043E\u0439 \u0438\u0433\u0440\u044B \xAB\u041A\u0442\u043E \u044F?\xBB (\u0423\u0433\u0430\u0434\u0430\u0439 \u0441\u0435\u0431\u044F). \u041F\u0440\u0438\u0434\u0443\u043C\u044B\u0432\u0430\u0439 \u0443\u0437\u043D\u0430\u0432\u0430\u0435\u043C\u044B\u0445, \u044F\u0440\u043A\u0438\u0445 \u0438 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u043D\u044B\u0445 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435\u0439 \u043D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C \u044F\u0437\u044B\u043A\u0435, \u043A\u043E\u0442\u043E\u0440\u044B\u0445 \u0440\u0435\u0430\u043B\u044C\u043D\u043E \u043E\u0442\u0433\u0430\u0434\u0430\u0442\u044C \u0432\u043E\u043F\u0440\u043E\u0441\u0430\u043C\u0438 \xAB\u0414\u0430/\u041D\u0435\u0442\xBB. \u041D\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439 \u043C\u0430\u043B\u043E\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0445 \u043B\u044E\u0434\u0435\u0439.",
    input: `\u0421\u0433\u0435\u043D\u0435\u0440\u0438\u0440\u0443\u0439 \u0440\u043E\u0432\u043D\u043E ${count} \u0440\u0430\u0437\u043D\u044B\u0445 \u0443\u0437\u043D\u0430\u0432\u0430\u0435\u043C\u044B\u0445 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435\u0439 \u0434\u043B\u044F \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438 \xAB${categoryName}\xBB. ${excludeNote} \u0412\u0435\u0440\u043D\u0438 \u0442\u043E\u043B\u044C\u043A\u043E JSON \u043C\u0430\u0441\u0441\u0438\u0432 \u043E\u0431\u044A\u0435\u043A\u0442\u043E\u0432 \u0441 \u043F\u043E\u043B\u044F\u043C\u0438 name (\u0438\u043C\u044F \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 \u043D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C, 1-3 \u0441\u043B\u043E\u0432\u0430) \u0438 tag (\u043A\u043E\u0440\u043E\u0442\u043A\u0430\u044F \u0440\u0443\u0431\u0440\u0438\u043A\u0430, \u043D\u0430\u043F\u0440\u0438\u043C\u0435\u0440 \xAB\u041A\u0438\u043D\u043E\xBB, \xAB\u0418\u0441\u0442\u043E\u0440\u0438\u044F\xBB, \xAB\u0418\u0433\u0440\u044B\xBB).`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "\u0418\u043C\u044F \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 \u043D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C \u044F\u0437\u044B\u043A\u0435" },
            tag: { type: "string", description: "\u041A\u043E\u0440\u043E\u0442\u043A\u0430\u044F \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u044F \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430" }
          },
          required: ["name", "tag"]
        }
      }
    }
  });
  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error("\u0418\u0418 \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u0441\u043F\u0438\u0441\u043E\u043A \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435\u0439.");
  }
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0444\u043E\u0440\u043C\u0430\u0442 \u043E\u0442\u0432\u0435\u0442\u0430 \u043E\u0442 \u0418\u0418 \u043F\u0440\u0438 \u0432\u044B\u0431\u043E\u0440\u0435 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435\u0439.");
  }
  return parsed.slice(0, count);
}
async function answerQuestionWithAI(character, question) {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: "gemini-4-hydrogen",
    store: false,
    generation_config: { thinking_level: "low" },
    system_instruction: '\u0422\u044B \u0447\u0435\u0441\u0442\u043D\u044B\u0439 \u0432\u0435\u0434\u0443\u0449\u0438\u0439 \u0438\u0433\u0440\u044B \xAB\u041A\u0442\u043E \u044F?\xBB. \u0418\u0433\u0440\u043E\u043A \u043F\u044B\u0442\u0430\u0435\u0442\u0441\u044F \u0443\u0433\u0430\u0434\u0430\u0442\u044C \u0441\u0432\u043E\u0435\u0433\u043E \u0437\u0430\u0433\u0430\u0434\u0430\u043D\u043D\u043E\u0433\u043E \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430. \u041E\u0442\u0432\u0435\u0447\u0430\u0439 \u0441\u0442\u0440\u043E\u0433\u043E \u043F\u043E \u0444\u0430\u043A\u0442\u0430\u043C \u043E \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435: "yes" (\u0414\u0430), "no" (\u041D\u0435\u0442) \u0438\u043B\u0438 "maybe" (\u0427\u0430\u0441\u0442\u0438\u0447\u043D\u043E / \u0417\u0430\u0432\u0438\u0441\u0438\u0442 \u043E\u0442 \u0432\u0435\u0440\u0441\u0438\u0438). \u041D\u0418\u041A\u041E\u0413\u0414\u0410 \u043D\u0435 \u043D\u0430\u0437\u044B\u0432\u0430\u0439 \u0438\u043C\u044F \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 \u0438 \u043D\u0435 \u0440\u0430\u0441\u043A\u0440\u044B\u0432\u0430\u0439 \u0435\u0433\u043E \u043D\u0430\u043F\u0440\u044F\u043C\u0443\u044E \u0432 \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0438!',
    input: `\u0417\u0430\u0433\u0430\u0434\u0430\u043D\u043D\u044B\u0439 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436: \xAB${character}\xBB. \u0412\u043E\u043F\u0440\u043E\u0441 \u0438\u0433\u0440\u043E\u043A\u0430: \xAB${question}\xBB. \u041E\u0442\u0432\u0435\u0442\u044C \u0432 JSON: vote ("yes" | "no" | "maybe") \u0438 \u043A\u043E\u0440\u043E\u0442\u043A\u0438\u0439 \u043D\u0435\u0439\u0442\u0440\u0430\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439 \u043D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C (\u0434\u043E 6 \u0441\u043B\u043E\u0432, \u0431\u0435\u0437 \u0441\u043F\u043E\u0439\u043B\u0435\u0440\u043E\u0432).`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          vote: { type: "string", enum: ["yes", "no", "maybe"] },
          note: { type: "string", description: "\u041A\u043E\u0440\u043E\u0442\u043A\u0438\u0439 \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439 \u0431\u0435\u0437 \u0440\u0430\u0441\u043A\u0440\u044B\u0442\u0438\u044F \u0438\u043C\u0435\u043D\u0438" }
        },
        required: ["vote", "note"]
      }
    }
  });
  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error("\u0418\u0418 \u043D\u0435 \u0441\u043C\u043E\u0433 \u043E\u0442\u0432\u0435\u0442\u0438\u0442\u044C \u043D\u0430 \u0432\u043E\u043F\u0440\u043E\u0441.");
  }
  const parsed = JSON.parse(raw);
  return {
    vote: parsed.vote === "yes" || parsed.vote === "no" ? parsed.vote : "maybe",
    note: (parsed.note || "").slice(0, 80)
  };
}
async function generateHintWithAI(character, previousHints, askedQuestions) {
  const ai = getAiClient();
  const prev = previousHints.length > 0 ? `\u0423\u0436\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0438 (\u043D\u0435 \u043F\u043E\u0432\u0442\u043E\u0440\u044F\u0439 \u0438\u0445): ${previousHints.join(" | ")}.` : "";
  const qs = askedQuestions.length > 0 ? `\u0418\u0433\u0440\u043E\u043A \u0443\u0436\u0435 \u0441\u043F\u0440\u0430\u0448\u0438\u0432\u0430\u043B: ${askedQuestions.slice(-6).join("; ")}.` : "";
  const interaction = await ai.interactions.create({
    model: "gemini-4-hydrogen",
    store: false,
    generation_config: { thinking_level: "low" },
    system_instruction: "\u0422\u044B \u0432\u0435\u0434\u0443\u0449\u0438\u0439 \u0438\u0433\u0440\u044B \xAB\u041A\u0442\u043E \u044F?\xBB. \u0414\u0430\u0439 \u0438\u0433\u0440\u043E\u043A\u0443 \u043E\u0434\u043D\u0443 \u0443\u043C\u043D\u0443\u044E, \u043F\u043E\u043B\u0435\u0437\u043D\u0443\u044E, \u043D\u043E \u041D\u0415 \u043E\u0447\u0435\u0432\u0438\u0434\u043D\u0443\u044E \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0443 \u043E \u0435\u0433\u043E \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435 \u043D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C \u044F\u0437\u044B\u043A\u0435 (1 \u043A\u043E\u0440\u043E\u0442\u043A\u043E\u0435 \u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u0435, \u0434\u043E 16 \u0441\u043B\u043E\u0432). \u041A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0447\u0435\u0441\u043A\u0438 \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E \u043D\u0430\u0437\u044B\u0432\u0430\u0442\u044C \u0438\u043C\u044F, \u0444\u0430\u043C\u0438\u043B\u0438\u044E, \u043F\u0441\u0435\u0432\u0434\u043E\u043D\u0438\u043C \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 \u0438\u043B\u0438 \u043F\u0440\u044F\u043C\u0443\u044E \u043F\u0435\u0440\u0432\u0443\u044E \u0431\u0443\u043A\u0432\u0443.",
    input: `\u041F\u0435\u0440\u0441\u043E\u043D\u0430\u0436: \xAB${character}\xBB. ${prev} ${qs} \u0421\u0444\u043E\u0440\u043C\u0443\u043B\u0438\u0440\u0443\u0439 \u043D\u043E\u0432\u0443\u044E \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0443 \u0432 JSON.`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          hint: { type: "string", description: "\u041A\u043E\u0440\u043E\u0442\u043A\u0430\u044F \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0430 \u0431\u0435\u0437 \u0441\u043F\u043E\u0439\u043B\u0435\u0440\u043E\u0432" }
        },
        required: ["hint"]
      }
    }
  });
  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error("\u0418\u0418 \u043D\u0435 \u0441\u043C\u043E\u0433 \u043F\u0440\u0438\u0434\u0443\u043C\u0430\u0442\u044C \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0443.");
  }
  const parsed = JSON.parse(raw);
  return (parsed.hint || "").trim();
}
async function verifyGuessWithAI(secretCharacter, playerGuess) {
  const normSecret = secretCharacter.trim().toLowerCase().replace(/ё/g, "\u0435");
  const normGuess = playerGuess.trim().toLowerCase().replace(/ё/g, "\u0435");
  if (normSecret === normGuess) {
    return { matched: true, explanation: "\u0422\u043E\u0447\u043D\u043E\u0435 \u043F\u043E\u043F\u0430\u0434\u0430\u043D\u0438\u0435!" };
  }
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: "gemini-4-hydrogen",
    store: false,
    generation_config: { thinking_level: "low" },
    system_instruction: '\u0422\u044B \u0441\u0443\u0434\u044C\u044F \u0438\u0433\u0440\u044B \xAB\u041A\u0442\u043E \u044F?\xBB. \u0421\u0440\u0430\u0432\u043D\u0438 \u0437\u0430\u0433\u0430\u0434\u0430\u043D\u043D\u043E\u0433\u043E \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 \u0438 \u0434\u043E\u0433\u0430\u0434\u043A\u0443 \u0438\u0433\u0440\u043E\u043A\u0430. \u0421\u0447\u0438\u0442\u0430\u0439 \u0441\u043E\u0432\u043F\u0430\u0434\u0435\u043D\u0438\u0435\u043C, \u0435\u0441\u043B\u0438 \u0438\u0433\u0440\u043E\u043A \u043D\u0430\u0437\u0432\u0430\u043B \u0442\u043E\u0433\u043E \u0436\u0435 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 (\u043D\u0430\u043F\u0440\u0438\u043C\u0435\u0440, "\u0422\u043E\u043D\u0438 \u0421\u0442\u0430\u0440\u043A" \u0438 "\u0416\u0435\u043B\u0435\u0437\u043D\u044B\u0439 \u0447\u0435\u043B\u043E\u0432\u0435\u043A", "\u0413\u0430\u0440\u0440\u0438" \u0438 "\u0413\u0430\u0440\u0440\u0438 \u041F\u043E\u0442\u0442\u0435\u0440", "\u0428\u0435\u0440\u043B\u043E\u043A" \u0438 "\u0428\u0435\u0440\u043B\u043E\u043A \u0425\u043E\u043B\u043C\u0441", \u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B \u043C\u0435\u043B\u043A\u0438\u0435 \u043E\u043F\u0435\u0447\u0430\u0442\u043A\u0438). \u041D\u043E \u043D\u0435 \u0437\u0430\u0441\u0447\u0438\u0442\u044B\u0432\u0430\u0439 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u043E\u0431\u0449\u0438\u0435 \u043E\u0442\u0432\u0435\u0442\u044B ("\u043A\u0430\u043A\u043E\u0439-\u0442\u043E \u0441\u0443\u043F\u0435\u0440\u0433\u0435\u0440\u043E\u0439").',
    input: `\u0417\u0430\u0433\u0430\u0434\u0430\u043D\u043E: \xAB${secretCharacter}\xBB. \u0414\u043E\u0433\u0430\u0434\u043A\u0430 \u0438\u0433\u0440\u043E\u043A\u0430: \xAB${playerGuess}\xBB. \u041E\u0442\u0432\u0435\u0442\u044C JSON: matched (boolean) \u0438 explanation (\u043A\u043E\u0440\u043E\u0442\u043A\u043E \u0434\u043E 8 \u0441\u043B\u043E\u0432, \u043D\u0435 \u0440\u0430\u0441\u043A\u0440\u044B\u0432\u0430\u044F \u043F\u0440\u0430\u0432\u0438\u043B\u044C\u043D\u043E\u0433\u043E \u043E\u0442\u0432\u0435\u0442\u0430 \u0435\u0441\u043B\u0438 matched=false!).`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          matched: { type: "boolean" },
          explanation: { type: "string" }
        },
        required: ["matched", "explanation"]
      }
    }
  });
  const raw = interaction.output_text?.trim();
  if (!raw) {
    return { matched: false, explanation: "\u041D\u0435 \u0441\u043E\u0432\u043F\u0430\u043B\u043E" };
  }
  const parsed = JSON.parse(raw);
  return {
    matched: Boolean(parsed.matched),
    explanation: (parsed.explanation || "").trim()
  };
}
async function decideBotMoveWithAI(qaHistory, hints, questionsAsked) {
  const ai = getAiClient();
  const historyText = qaHistory.length > 0 ? qaHistory.map((item, i) => `${i + 1}. \xAB${item.question}\xBB -> ${item.answer}`).join("\n") : "\u0412\u043E\u043F\u0440\u043E\u0441\u043E\u0432 \u0435\u0449\u0451 \u043D\u0435 \u0431\u044B\u043B\u043E.";
  const hintsText = hints.length > 0 ? `\u041F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0438: ${hints.join(" | ")}` : "";
  const mustGuessNote = questionsAsked >= 6 ? '\u0422\u044B \u0443\u0436\u0435 \u0437\u0430\u0434\u0430\u043B \u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u0432\u043E\u043F\u0440\u043E\u0441\u043E\u0432 \u2014 \u0435\u0441\u043B\u0438 \u0435\u0441\u0442\u044C \u0441\u0438\u043B\u044C\u043D\u0430\u044F \u0432\u0435\u0440\u0441\u0438\u044F, \u0432\u044B\u0431\u0435\u0440\u0438 action="guess" \u0438 \u043D\u0430\u0437\u043E\u0432\u0438 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430.' : '\u0415\u0441\u043B\u0438 \u0435\u0449\u0451 \u043C\u0430\u043B\u043E \u0438\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u0438 (\u043C\u0435\u043D\u044C\u0448\u0435 3 \u0432\u043E\u043F\u0440\u043E\u0441\u043E\u0432), \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E \u0432\u044B\u0431\u0435\u0440\u0438 action="ask" \u0438 \u0437\u0430\u0434\u0430\u0439 \u0441\u0443\u0436\u0430\u044E\u0449\u0438\u0439 \u0432\u043E\u043F\u0440\u043E\u0441 \u043D\u0430 \u0414\u0430/\u041D\u0435\u0442.';
  const interaction = await ai.interactions.create({
    model: "gemini-4-hydrogen",
    store: false,
    generation_config: { thinking_level: "low" },
    system_instruction: '\u0422\u044B \u0438\u0433\u0440\u043E\u043A-\u0431\u043E\u0442 \u0432 \u043D\u0430\u0441\u0442\u043E\u043B\u044C\u043D\u043E\u0439 \u0438\u0433\u0440\u0435 \xAB\u041A\u0442\u043E \u044F?\xBB. \u0422\u044B \u041D\u0415 \u0437\u043D\u0430\u0435\u0448\u044C \u0441\u0432\u043E\u0435\u0433\u043E \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 \u0438 \u043F\u044B\u0442\u0430\u0435\u0448\u044C\u0441\u044F \u043B\u043E\u0433\u0438\u0447\u0435\u0441\u043A\u0438 \u043E\u0442\u0433\u0430\u0434\u0430\u0442\u044C \u0435\u0433\u043E \u043F\u043E \u043E\u0442\u0432\u0435\u0442\u0430\u043C. \u0413\u043E\u0432\u043E\u0440\u0438 \u043D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C \u044F\u0437\u044B\u043A\u0435. \u0412\u043E\u0437\u0432\u0440\u0430\u0449\u0430\u0439 JSON {action: "ask"|"guess", text: string}.',
    input: `\u0418\u0441\u0442\u043E\u0440\u0438\u044F \u0442\u0432\u043E\u0438\u0445 \u0432\u043E\u043F\u0440\u043E\u0441\u043E\u0432 \u0438 \u043E\u0442\u0432\u0435\u0442\u043E\u0432:
${historyText}
${hintsText}
${mustGuessNote}
\u0415\u0441\u043B\u0438 action="ask", \u0437\u0430\u0434\u0430\u0439 1 \u043A\u043E\u0440\u043E\u0442\u043A\u0438\u0439 \u0432\u043E\u043F\u0440\u043E\u0441 \u043D\u0430 \u0414\u0430/\u041D\u0435\u0442 (\u043D\u0435 \u043F\u043E\u0432\u0442\u043E\u0440\u044F\u0439 \u043F\u0440\u043E\u0448\u043B\u044B\u0435). \u0415\u0441\u043B\u0438 action="guess", \u043D\u0430\u0437\u043E\u0432\u0438 \u0438\u043C\u044F \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 (1-3 \u0441\u043B\u043E\u0432\u0430).`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["ask", "guess"] },
          text: { type: "string" }
        },
        required: ["action", "text"]
      }
    }
  });
  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error("\u0411\u043E\u0442 \u043D\u0435 \u0441\u043C\u043E\u0433 \u0432\u044B\u0431\u0440\u0430\u0442\u044C \u0445\u043E\u0434.");
  }
  const parsed = JSON.parse(raw);
  return {
    action: parsed.action === "guess" ? "guess" : "ask",
    text: (parsed.text || "\u042F \u0447\u0435\u043B\u043E\u0432\u0435\u043A?").trim().slice(0, 140)
  };
}

// server/roomEngine.ts
import crypto from "node:crypto";
var BOT_NAMES = [
  "\u0411\u043E\u0442 \u041C\u0430\u043A\u0441",
  "\u0411\u043E\u0442 \u0410\u043B\u0438\u0441\u0430",
  "\u0411\u043E\u0442 \u0420\u043E\u043C\u0430",
  "\u0411\u043E\u0442 \u041B\u0435\u0440\u0430",
  "\u0411\u043E\u0442 \u0422\u0438\u043C\u0443\u0440",
  "\u0411\u043E\u0442 \u041D\u0438\u043A\u0430",
  "\u0411\u043E\u0442 \u0414\u0435\u043D\u0438\u0441",
  "\u0411\u043E\u0442 \u0421\u043E\u043D\u044F",
  "\u0411\u043E\u0442 \u041A\u0438\u0440\u0438\u043B\u043B"
];
var rooms = /* @__PURE__ */ new Map();
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const anyHumanConnected = room.players.some((p) => !p.isBot && p.connected);
    if (!anyHumanConnected && now - room.lastActivityAt > 15 * 60 * 1e3) {
      if (room.turnTimer) clearTimeout(room.turnTimer);
      if (room.botTimer) clearTimeout(room.botTimer);
      rooms.delete(code);
    }
  }
}, 5 * 60 * 1e3);
function makeId() {
  return crypto.randomBytes(6).toString("hex");
}
function sendToSocket(ws, msg) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(msg));
  }
}
function pushChat(room, entry) {
  room.chat.push({
    ...entry,
    id: makeId(),
    timestamp: Date.now()
  });
  if (room.chat.length > 100) {
    room.chat = room.chat.slice(-100);
  }
}
function getAssignmentTarget(room, playerId) {
  if (room.phase !== "ASSIGNING" || room.mode !== "friends" || room.players.length < 2) {
    return null;
  }
  const idx = room.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return null;
  const target = room.players[(idx + 1) % room.players.length];
  return { id: target.id, name: target.name };
}
function buildStateForViewer(room, viewerId) {
  const viewer = room.players.find((p) => p.id === viewerId);
  const players = room.players.map((p) => {
    const hideCharacter = p.id === viewerId && !p.guessed && room.phase !== "GAME_OVER";
    return {
      id: p.id,
      name: p.name,
      seatIndex: p.seatIndex,
      connected: p.connected,
      isHost: p.isHost,
      isBot: p.isBot,
      character: hideCharacter ? null : p.character,
      characterCategory: hideCharacter ? void 0 : p.characterCategory,
      assignedBy: hideCharacter ? void 0 : p.assignedBy,
      guessed: p.guessed,
      guessRank: p.guessRank,
      questionsAsked: p.questionsAsked,
      hintsUsed: p.hintsUsed,
      maxHints: p.maxHints,
      score: p.score,
      hasAssignedTarget: p.hasAssignedTarget
    };
  });
  return {
    roomCode: room.roomCode,
    phase: room.phase,
    mode: room.mode,
    category: room.category,
    turnDurationSec: room.turnDurationSec,
    maxHintsPerPlayer: room.maxHintsPerPlayer,
    roundNumber: room.roundNumber,
    players,
    currentTurnPlayerId: room.currentTurnPlayerId,
    turnEndsAt: room.turnEndsAt,
    serverTime: Date.now(),
    activeQuestion: room.activeQuestion,
    pendingGuess: room.pendingGuess,
    myHints: viewer ? viewer.hints : [],
    assignmentTarget: getAssignmentTarget(room, viewerId),
    chat: room.chat,
    aiBusy: room.aiBusy
  };
}
function broadcastState(room) {
  room.lastActivityAt = Date.now();
  for (const p of room.players) {
    if (p.ws && p.ws.readyState === 1) {
      sendToSocket(p.ws, {
        type: "state",
        state: buildStateForViewer(room, p.id)
      });
    }
  }
}
function broadcastToast(room, tone, message) {
  for (const p of room.players) {
    sendToSocket(p.ws, { type: "toast", tone, message });
  }
}
function scheduleTurnTimer(room) {
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  if (room.phase !== "PLAYING" || !room.currentTurnPlayerId) {
    room.turnEndsAt = null;
    return;
  }
  room.turnEndsAt = Date.now() + room.turnDurationSec * 1e3;
  const activeId = room.currentTurnPlayerId;
  room.turnTimer = setTimeout(() => {
    if (room.phase === "PLAYING" && room.currentTurnPlayerId === activeId) {
      const activePlayer = room.players.find((p) => p.id === activeId);
      pushChat(room, {
        senderId: "system",
        senderName: "\u0422\u0430\u0439\u043C\u0435\u0440",
        type: "system",
        text: `\u0412\u0440\u0435\u043C\u044F \u0445\u043E\u0434\u0430 \u0438\u0433\u0440\u043E\u043A\u0430 ${activePlayer?.name ?? ""} \u0432\u044B\u0448\u043B\u043E.`
      });
      advanceTurn(room);
    }
  }, room.turnDurationSec * 1e3);
}
function scheduleBotTurn(room) {
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (room.phase !== "PLAYING" || !room.currentTurnPlayerId) return;
  const bot = room.players.find((p) => p.id === room.currentTurnPlayerId);
  if (!bot || !bot.isBot || bot.guessed || !bot.character) return;
  const botId = bot.id;
  room.botTimer = setTimeout(async () => {
    if (room.phase !== "PLAYING" || room.currentTurnPlayerId !== botId || bot.guessed || !bot.character) {
      return;
    }
    try {
      const move = await decideBotMoveWithAI(
        bot.qaHistory,
        bot.hints.map((h) => h.text),
        bot.questionsAsked
      );
      if (room.phase !== "PLAYING" || room.currentTurnPlayerId !== botId) return;
      if (move.action === "guess") {
        const check = await verifyGuessWithAI(bot.character, move.text);
        if (room.phase !== "PLAYING" || room.currentTurnPlayerId !== botId) return;
        if (check.matched) {
          markPlayerGuessed(room, bot, check.explanation);
          return;
        }
        pushChat(room, {
          senderId: bot.id,
          senderName: bot.name,
          type: "guess",
          text: `${bot.name} \u043F\u0440\u0435\u0434\u043F\u043E\u043B\u043E\u0436\u0438\u043B(\u0430): \xAB${move.text}\xBB \u2014 \u043C\u0438\u043C\u043E.`
        });
        broadcastState(room);
        room.botTimer = setTimeout(() => {
          if (room.phase === "PLAYING" && room.currentTurnPlayerId === botId) {
            advanceTurn(room);
          }
        }, 1200);
        return;
      }
      bot.questionsAsked += 1;
      bot.askedHistory.push(move.text);
      const q = {
        id: makeId(),
        askerId: bot.id,
        askerName: bot.name,
        text: move.text,
        createdAt: Date.now(),
        votes: []
      };
      room.activeQuestion = q;
      pushChat(room, {
        senderId: bot.id,
        senderName: bot.name,
        type: "question",
        text: move.text
      });
      broadcastState(room);
      const ans = await answerQuestionWithAI(bot.character, move.text);
      if (room.phase !== "PLAYING" || room.currentTurnPlayerId !== botId) return;
      if (room.activeQuestion?.id === q.id) {
        room.activeQuestion.aiAnswer = ans;
      }
      const label = ans.vote === "yes" ? "\u0414\u0430" : ans.vote === "no" ? "\u041D\u0435\u0442" : "\u0427\u0430\u0441\u0442\u0438\u0447\u043D\u043E";
      bot.qaHistory.push({ question: move.text, answer: label });
      broadcastState(room);
      room.botTimer = setTimeout(() => {
        if (room.phase === "PLAYING" && room.currentTurnPlayerId === botId) {
          advanceTurn(room);
        }
      }, 1800);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "\u0411\u043E\u0442 \u043F\u0440\u043E\u043F\u0443\u0441\u0442\u0438\u043B \u0445\u043E\u0434 \u0438\u0437-\u0437\u0430 \u043E\u0448\u0438\u0431\u043A\u0438 \u0418\u0418.";
      broadcastToast(room, "error", errMsg);
      if (room.phase === "PLAYING" && room.currentTurnPlayerId === botId) {
        advanceTurn(room);
      }
    }
  }, 1300);
}
function advanceTurn(room) {
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  const unguessed = room.players.filter((p) => !p.guessed);
  if (unguessed.length === 0) {
    finishRound(room);
    return;
  }
  room.activeQuestion = null;
  room.pendingGuess = null;
  const currentIdx = room.players.findIndex(
    (p) => p.id === room.currentTurnPlayerId
  );
  let nextPlayer = null;
  for (let offset = 1; offset <= room.players.length; offset++) {
    const candidate = room.players[(Math.max(currentIdx, 0) + offset) % room.players.length];
    if (!candidate.guessed) {
      nextPlayer = candidate;
      break;
    }
  }
  room.currentTurnPlayerId = nextPlayer ? nextPlayer.id : unguessed[0].id;
  scheduleTurnTimer(room);
  broadcastState(room);
  scheduleBotTurn(room);
}
function finishRound(room) {
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  room.phase = "GAME_OVER";
  room.currentTurnPlayerId = null;
  room.turnEndsAt = null;
  room.activeQuestion = null;
  room.pendingGuess = null;
  pushChat(room, {
    senderId: "system",
    senderName: "\u0418\u0433\u0440\u0430",
    type: "system",
    text: `\u0420\u0430\u0443\u043D\u0434 ${room.roundNumber} \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D! \u0412\u0441\u0435 \u043A\u0430\u0440\u0442\u044B \u0440\u0430\u0441\u043A\u0440\u044B\u0442\u044B.`
  });
  broadcastState(room);
}
function startPlayingPhase(room) {
  room.phase = "PLAYING";
  room.activeQuestion = null;
  room.pendingGuess = null;
  const first = room.players.find((p) => !p.guessed) ?? room.players[0];
  room.currentTurnPlayerId = first ? first.id : null;
  scheduleTurnTimer(room);
  pushChat(room, {
    senderId: "system",
    senderName: "\u0418\u0433\u0440\u0430",
    type: "system",
    text: `\u0420\u0430\u0443\u043D\u0434 ${room.roundNumber} \u043D\u0430\u0447\u0430\u043B\u0441\u044F! \u041F\u0435\u0440\u0432\u044B\u043C \u0445\u043E\u0434\u0438\u0442 ${first?.name ?? "\u0438\u0433\u0440\u043E\u043A"}.`
  });
  broadcastState(room);
  scheduleBotTurn(room);
}
function markPlayerGuessed(room, player, reasonText) {
  const rank = room.players.filter((p) => p.guessed).length + 1;
  player.guessed = true;
  player.guessRank = rank;
  const earned = Math.max(
    15,
    120 - (rank - 1) * 10 - player.questionsAsked * 4 - player.hintsUsed * 15
  );
  player.score += earned;
  pushChat(room, {
    senderId: player.id,
    senderName: player.name,
    type: "guess",
    text: `${player.name} \u0443\u0433\u0430\u0434\u0430\u043B \u0441\u0432\u043E\u0435\u0433\u043E \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 \u2014 \xAB${player.character}\xBB! (+${earned} \u043E\u0447\u043A\u043E\u0432, \u043C\u0435\u0441\u0442\u043E #${rank}). ${reasonText}`
  });
  broadcastToast(
    room,
    "success",
    `${player.name} \u0443\u0433\u0430\u0434\u0430\u043B(\u0430): ${player.character}!`
  );
  const remaining = room.players.filter((p) => !p.guessed);
  if (remaining.length === 0) {
    finishRound(room);
  } else if (room.currentTurnPlayerId === player.id) {
    advanceTurn(room);
  } else {
    broadcastState(room);
  }
}
function attachSocketToEngine(ws) {
  let boundRoomCode = null;
  let boundPlayerId = null;
  ws.on("message", async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      sendToSocket(ws, { type: "error", message: "\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0444\u043E\u0440\u043C\u0430\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F." });
      return;
    }
    if (msg.type === "ping") {
      sendToSocket(ws, { type: "pong", serverTime: Date.now() });
      return;
    }
    if (msg.type === "join_room") {
      const cleanCode = (msg.roomCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 12);
      const cleanName = (msg.playerName || "").trim().slice(0, 24);
      if (!cleanCode || !cleanName) {
        sendToSocket(ws, {
          type: "error",
          message: "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0438\u043C\u044F \u0438 \u043A\u043E\u0434 \u043A\u043E\u043C\u043D\u0430\u0442\u044B."
        });
        return;
      }
      let room2 = rooms.get(cleanCode);
      if (!room2) {
        room2 = {
          roomCode: cleanCode,
          phase: "LOBBY",
          mode: msg.mode ?? "ai",
          category: msg.category ?? "mix",
          turnDurationSec: msg.turnDurationSec ?? DEFAULT_TURN_DURATION_SEC,
          maxHintsPerPlayer: DEFAULT_MAX_HINTS,
          roundNumber: 1,
          players: [],
          currentTurnPlayerId: null,
          turnEndsAt: null,
          turnTimer: null,
          botTimer: null,
          activeQuestion: null,
          pendingGuess: null,
          chat: [],
          usedCharacters: [],
          aiBusy: false,
          lastActivityAt: Date.now()
        };
        rooms.set(cleanCode, room2);
      }
      let player = msg.playerId ? room2.players.find((p) => p.id === msg.playerId) : void 0;
      if (!player && room2.phase !== "LOBBY" && !room2.players.some((p) => !p.isBot && p.connected)) {
        if (room2.turnTimer) {
          clearTimeout(room2.turnTimer);
          room2.turnTimer = null;
        }
        if (room2.botTimer) {
          clearTimeout(room2.botTimer);
          room2.botTimer = null;
        }
        room2.phase = "LOBBY";
        room2.players = [];
        room2.currentTurnPlayerId = null;
        room2.turnEndsAt = null;
        room2.activeQuestion = null;
        room2.pendingGuess = null;
        room2.chat = [];
      }
      if (player) {
        player.connected = true;
        player.name = cleanName;
        player.ws = ws;
      } else {
        if (room2.players.length >= MAX_PLAYERS) {
          sendToSocket(ws, {
            type: "error",
            message: `\u041A\u043E\u043C\u043D\u0430\u0442\u0430 ${cleanCode} \u0437\u0430\u043F\u043E\u043B\u043D\u0435\u043D\u0430 (\u043C\u0430\u043A\u0441\u0438\u043C\u0443\u043C ${MAX_PLAYERS} \u0438\u0433\u0440\u043E\u043A\u043E\u0432).`
          });
          return;
        }
        if (room2.phase !== "LOBBY") {
          sendToSocket(ws, {
            type: "error",
            message: "\u0418\u0433\u0440\u0430 \u0432 \u044D\u0442\u043E\u0439 \u043A\u043E\u043C\u043D\u0430\u0442\u0435 \u0443\u0436\u0435 \u0438\u0434\u0451\u0442. \u041F\u043E\u0434\u043E\u0436\u0434\u0438\u0442\u0435 \u043E\u043A\u043E\u043D\u0447\u0430\u043D\u0438\u044F \u0440\u0430\u0443\u043D\u0434\u0430."
          });
          return;
        }
        const isFirst = room2.players.length === 0;
        player = {
          id: makeId(),
          name: cleanName,
          seatIndex: room2.players.length,
          connected: true,
          isHost: isFirst,
          isBot: false,
          character: null,
          guessed: false,
          questionsAsked: 0,
          hintsUsed: 0,
          maxHints: room2.maxHintsPerPlayer,
          score: 0,
          hasAssignedTarget: false,
          hints: [],
          askedHistory: [],
          qaHistory: [],
          ws
        };
        room2.players.push(player);
        pushChat(room2, {
          senderId: "system",
          senderName: "\u041B\u043E\u0431\u0431\u0438",
          type: "system",
          text: `${player.name} \u043F\u0440\u0438\u0441\u043E\u0435\u0434\u0438\u043D\u0438\u043B\u0441\u044F \u043A \u0441\u0442\u043E\u043B\u0443.`
        });
      }
      boundRoomCode = cleanCode;
      boundPlayerId = player.id;
      sendToSocket(ws, {
        type: "joined",
        playerId: player.id,
        roomCode: cleanCode
      });
      broadcastState(room2);
      return;
    }
    if (!boundRoomCode || !boundPlayerId) {
      sendToSocket(ws, { type: "error", message: "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u043A\u043E\u043C\u043D\u0430\u0442\u0443." });
      return;
    }
    const room = rooms.get(boundRoomCode);
    if (!room) {
      sendToSocket(ws, { type: "error", message: "\u041A\u043E\u043C\u043D\u0430\u0442\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430." });
      return;
    }
    const actor = room.players.find((p) => p.id === boundPlayerId);
    if (!actor) {
      sendToSocket(ws, { type: "error", message: "\u0418\u0433\u0440\u043E\u043A \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u0432 \u043A\u043E\u043C\u043D\u0430\u0442\u0435." });
      return;
    }
    switch (msg.type) {
      case "update_settings": {
        if (!actor.isHost || room.phase !== "LOBBY") return;
        if (msg.mode) room.mode = msg.mode;
        if (msg.category) room.category = msg.category;
        if (msg.turnDurationSec && [30, 45, 60, 90].includes(msg.turnDurationSec)) {
          room.turnDurationSec = msg.turnDurationSec;
        }
        broadcastState(room);
        break;
      }
      case "start_game": {
        if (!actor.isHost || room.phase !== "LOBBY") return;
        if (room.mode === "friends" && room.players.length < 2) {
          sendToSocket(ws, {
            type: "error",
            message: "\u0414\u043B\u044F \u0440\u0435\u0436\u0438\u043C\u0430 \xAB\u0417\u0430\u0433\u0430\u0434\u044B\u0432\u0430\u0435\u0442 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A \u0440\u044F\u0434\u043E\u043C\xBB \u043D\u0443\u0436\u043D\u043E \u043C\u0438\u043D\u0438\u043C\u0443\u043C 2 \u0438\u0433\u0440\u043E\u043A\u0430 (\u0438\u043B\u0438 \u0432\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \xAB\u0417\u0430\u0433\u0430\u0434\u044B\u0432\u0430\u0435\u0442 \u0418\u0418\xBB)."
          });
          return;
        }
        for (const p of room.players) {
          p.character = null;
          p.characterCategory = void 0;
          p.assignedBy = void 0;
          p.guessed = false;
          p.guessRank = void 0;
          p.questionsAsked = 0;
          p.hintsUsed = 0;
          p.maxHints = room.maxHintsPerPlayer;
          p.hasAssignedTarget = false;
          p.hints = [];
          p.askedHistory = [];
          p.qaHistory = [];
        }
        if (room.mode === "friends") {
          room.phase = "ASSIGNING";
          const bots = room.players.filter((p) => p.isBot);
          if (bots.length > 0) {
            try {
              const botChars = await generateCharactersWithAI(
                bots.length,
                room.category,
                room.usedCharacters
              );
              bots.forEach((bot, idx) => {
                const targetInfo = getAssignmentTarget(room, bot.id);
                const targetPlayer = targetInfo ? room.players.find((pl) => pl.id === targetInfo.id) : void 0;
                if (targetPlayer) {
                  const pick = botChars[idx % botChars.length];
                  targetPlayer.character = pick.name;
                  targetPlayer.characterCategory = pick.tag;
                  targetPlayer.assignedBy = bot.name;
                  room.usedCharacters.push(pick.name);
                }
                bot.hasAssignedTarget = true;
              });
            } catch (err) {
              room.phase = "LOBBY";
              const errMsg = err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0418\u0418 \u043F\u0440\u0438 \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u0438 \u0431\u043E\u0442\u043E\u0432.";
              broadcastToast(room, "error", errMsg);
              broadcastState(room);
              return;
            }
          }
          pushChat(room, {
            senderId: "system",
            senderName: "\u0418\u0433\u0440\u0430",
            type: "system",
            text: "\u041A\u0430\u0436\u0434\u044B\u0439 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A \u0437\u0430\u0433\u0430\u0434\u044B\u0432\u0430\u0435\u0442 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 \u0434\u043B\u044F \u0441\u043E\u0441\u0435\u0434\u0430 \u0441\u043F\u0440\u0430\u0432\u0430!"
          });
          if (room.players.every((p) => p.hasAssignedTarget)) {
            startPlayingPhase(room);
          } else {
            broadcastState(room);
          }
          return;
        }
        room.aiBusy = true;
        broadcastState(room);
        try {
          const generated = await generateCharactersWithAI(
            room.players.length,
            room.category,
            room.usedCharacters
          );
          room.players.forEach((p, idx) => {
            const pick = generated[idx % generated.length];
            p.character = pick.name;
            p.characterCategory = pick.tag;
            p.assignedBy = "\u0418\u0418 \u0412\u0435\u0434\u0443\u0449\u0438\u0439";
            room.usedCharacters.push(pick.name);
          });
          room.aiBusy = false;
          startPlayingPhase(room);
        } catch (err) {
          room.aiBusy = false;
          room.phase = "LOBBY";
          const errMsg = err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0433\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u0438 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435\u0439 \u0447\u0435\u0440\u0435\u0437 \u0418\u0418.";
          broadcastToast(room, "error", errMsg);
          broadcastState(room);
        }
        break;
      }
      case "submit_assignment": {
        if (room.phase !== "ASSIGNING" || room.mode !== "friends") return;
        const expectedTarget = getAssignmentTarget(room, actor.id);
        if (!expectedTarget || expectedTarget.id !== msg.targetPlayerId) {
          sendToSocket(ws, {
            type: "error",
            message: "\u041D\u0435\u0432\u0435\u0440\u043D\u044B\u0439 \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044C \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430."
          });
          return;
        }
        const cleanChar = (msg.character || "").trim().slice(0, 48);
        if (cleanChar.length < 2) {
          sendToSocket(ws, {
            type: "error",
            message: "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0438\u043C\u044F \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0430 (\u043C\u0438\u043D\u0438\u043C\u0443\u043C 2 \u0441\u0438\u043C\u0432\u043E\u043B\u0430)."
          });
          return;
        }
        const targetPlayer = room.players.find((p) => p.id === expectedTarget.id);
        if (!targetPlayer) return;
        targetPlayer.character = cleanChar;
        targetPlayer.assignedBy = actor.name;
        actor.hasAssignedTarget = true;
        const allAssigned = room.players.every((p) => p.hasAssignedTarget);
        if (allAssigned) {
          startPlayingPhase(room);
        } else {
          broadcastState(room);
        }
        break;
      }
      case "ask_question": {
        if (room.phase !== "PLAYING") return;
        if (room.currentTurnPlayerId !== actor.id) {
          sendToSocket(ws, { type: "error", message: "\u0421\u0435\u0439\u0447\u0430\u0441 \u043D\u0435 \u0432\u0430\u0448 \u0445\u043E\u0434." });
          return;
        }
        const qText = (msg.text || "").trim().slice(0, 180);
        if (!qText) return;
        actor.questionsAsked += 1;
        actor.askedHistory.push(qText);
        const q = {
          id: makeId(),
          askerId: actor.id,
          askerName: actor.name,
          text: qText,
          createdAt: Date.now(),
          votes: []
        };
        room.activeQuestion = q;
        pushChat(room, {
          senderId: actor.id,
          senderName: actor.name,
          type: "question",
          text: qText
        });
        broadcastState(room);
        if ((room.mode === "ai" || room.players.length === 1) && actor.character) {
          try {
            const aiResp = await answerQuestionWithAI(actor.character, qText);
            if (room.activeQuestion?.id === q.id) {
              room.activeQuestion.aiAnswer = aiResp;
              broadcastState(room);
            }
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0442\u0432\u0435\u0442\u0430 \u0418\u0418.";
            sendToSocket(ws, { type: "toast", tone: "error", message: errMsg });
          }
        }
        break;
      }
      case "vote_question": {
        if (room.phase !== "PLAYING" || !room.activeQuestion) return;
        if (room.activeQuestion.id !== msg.questionId) return;
        if (room.activeQuestion.askerId === actor.id) {
          sendToSocket(ws, {
            type: "error",
            message: "\u041D\u0435\u043B\u044C\u0437\u044F \u0433\u043E\u043B\u043E\u0441\u043E\u0432\u0430\u0442\u044C \u0437\u0430 \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u0432\u043E\u043F\u0440\u043E\u0441."
          });
          return;
        }
        const vote = msg.vote === "yes" || msg.vote === "no" ? msg.vote : "maybe";
        const existing = room.activeQuestion.votes.find(
          (v) => v.playerId === actor.id
        );
        if (existing) {
          existing.vote = vote;
        } else {
          room.activeQuestion.votes.push({
            playerId: actor.id,
            playerName: actor.name,
            vote
          });
        }
        broadcastState(room);
        break;
      }
      case "request_hint": {
        if (room.phase !== "PLAYING" || actor.guessed) return;
        if (actor.hintsUsed >= actor.maxHints) {
          sendToSocket(ws, {
            type: "error",
            message: "\u0423 \u0432\u0430\u0441 \u0437\u0430\u043A\u043E\u043D\u0447\u0438\u043B\u0438\u0441\u044C \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0438 \u0432 \u044D\u0442\u043E\u043C \u0440\u0430\u0443\u043D\u0434\u0435."
          });
          return;
        }
        if (!actor.character) return;
        room.aiBusy = true;
        broadcastState(room);
        try {
          const hintText = await generateHintWithAI(
            actor.character,
            actor.hints.map((h) => h.text),
            actor.askedHistory
          );
          actor.hintsUsed += 1;
          actor.hints.push({
            id: makeId(),
            text: hintText,
            from: "\u0418\u0418 \u0412\u0435\u0434\u0443\u0449\u0438\u0439",
            timestamp: Date.now()
          });
          pushChat(room, {
            senderId: actor.id,
            senderName: actor.name,
            type: "hint",
            text: `${actor.name} \u0437\u0430\u043F\u0440\u043E\u0441\u0438\u043B(\u0430) \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0443 (${actor.hintsUsed}/${actor.maxHints}).`
          });
          room.aiBusy = false;
          broadcastState(room);
        } catch (err) {
          room.aiBusy = false;
          const errMsg = err instanceof Error ? err.message : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0443.";
          sendToSocket(ws, { type: "toast", tone: "error", message: errMsg });
          broadcastState(room);
        }
        break;
      }
      case "send_custom_hint": {
        if (room.phase !== "PLAYING") return;
        const target = room.players.find((p) => p.id === msg.targetPlayerId);
        if (!target || target.id === actor.id || target.guessed) return;
        const cleanHint = (msg.text || "").trim().slice(0, 140);
        if (!cleanHint) return;
        target.hints.push({
          id: makeId(),
          text: cleanHint,
          from: actor.name,
          timestamp: Date.now()
        });
        pushChat(room, {
          senderId: actor.id,
          senderName: actor.name,
          type: "hint",
          text: `${actor.name} \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u043B(\u0430) \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0443 \u0434\u043B\u044F ${target.name}.`
        });
        sendToSocket(target.ws, {
          type: "toast",
          tone: "info",
          message: `\u041D\u043E\u0432\u0430\u044F \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0430 \u043E\u0442 ${actor.name}!`
        });
        broadcastState(room);
        break;
      }
      case "submit_guess": {
        if (room.phase !== "PLAYING" || actor.guessed) return;
        if (room.currentTurnPlayerId !== actor.id) {
          sendToSocket(ws, { type: "error", message: "\u0423\u0433\u0430\u0434\u044B\u0432\u0430\u0442\u044C \u043C\u043E\u0436\u043D\u043E \u0442\u043E\u043B\u044C\u043A\u043E \u0432 \u0441\u0432\u043E\u0439 \u0445\u043E\u0434." });
          return;
        }
        const guess = (msg.guess || "").trim().slice(0, 64);
        if (!guess || !actor.character) return;
        if (room.mode === "ai" || room.players.length === 1) {
          room.aiBusy = true;
          broadcastState(room);
          try {
            const check = await verifyGuessWithAI(actor.character, guess);
            room.aiBusy = false;
            if (check.matched) {
              markPlayerGuessed(room, actor, check.explanation);
            } else {
              pushChat(room, {
                senderId: actor.id,
                senderName: actor.name,
                type: "guess",
                text: `${actor.name} \u043F\u0440\u0435\u0434\u043F\u043E\u043B\u043E\u0436\u0438\u043B(\u0430): \xAB${guess}\xBB \u2014 \u043C\u0438\u043C\u043E! (${check.explanation})`
              });
              broadcastToast(room, "info", `\u041D\u0435 \u0443\u0433\u0430\u0434\u0430\u043B\u0438: \xAB${guess}\xBB`);
              advanceTurn(room);
            }
          } catch (err) {
            room.aiBusy = false;
            const errMsg = err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 \u043E\u0442\u0432\u0435\u0442\u0430.";
            sendToSocket(ws, { type: "toast", tone: "error", message: errMsg });
            broadcastState(room);
          }
        } else {
          const normSecret = actor.character.trim().toLowerCase().replace(/ё/g, "\u0435");
          const normGuess = guess.trim().toLowerCase().replace(/ё/g, "\u0435");
          if (normSecret === normGuess) {
            markPlayerGuessed(room, actor, "\u0422\u043E\u0447\u043D\u043E\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0435\u043D\u0438\u0435!");
          } else {
            room.pendingGuess = {
              playerId: actor.id,
              playerName: actor.name,
              guess,
              createdAt: Date.now()
            };
            pushChat(room, {
              senderId: actor.id,
              senderName: actor.name,
              type: "guess",
              text: `${actor.name} \u043D\u0430\u0437\u044B\u0432\u0430\u0435\u0442 \u0432\u0430\u0440\u0438\u0430\u043D\u0442: \xAB${guess}\xBB. \u0414\u0440\u0443\u0437\u044C\u044F, \u0437\u0430\u0441\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u043C?`
            });
            broadcastState(room);
          }
        }
        break;
      }
      case "confirm_guess": {
        if (room.phase !== "PLAYING" || !room.pendingGuess) return;
        if (actor.id === room.pendingGuess.playerId) return;
        const target = room.players.find((p) => p.id === room.pendingGuess?.playerId);
        if (!target) return;
        const guessedText = room.pendingGuess.guess;
        room.pendingGuess = null;
        if (msg.accepted) {
          markPlayerGuessed(room, target, `\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u043E \u0438\u0433\u0440\u043E\u043A\u043E\u043C ${actor.name}.`);
        } else {
          pushChat(room, {
            senderId: actor.id,
            senderName: actor.name,
            type: "guess",
            text: `${actor.name} \u043E\u0442\u043A\u043B\u043E\u043D\u0438\u043B(\u0430) \u0434\u043E\u0433\u0430\u0434\u043A\u0443 \xAB${guessedText}\xBB. \u0425\u043E\u0434 \u043F\u0435\u0440\u0435\u0445\u043E\u0434\u0438\u0442 \u0434\u0430\u043B\u044C\u0448\u0435.`
          });
          advanceTurn(room);
        }
        break;
      }
      case "end_turn": {
        if (room.phase !== "PLAYING") return;
        if (room.currentTurnPlayerId !== actor.id) return;
        advanceTurn(room);
        break;
      }
      case "send_chat": {
        const text = (msg.text || "").trim().slice(0, 240);
        if (!text) return;
        pushChat(room, {
          senderId: actor.id,
          senderName: actor.name,
          type: "chat",
          text
        });
        broadcastState(room);
        break;
      }
      case "add_bot": {
        if (!actor.isHost || room.phase !== "LOBBY") return;
        if (room.players.length >= MAX_PLAYERS) {
          sendToSocket(ws, {
            type: "error",
            message: `\u0417\u0430 \u0441\u0442\u043E\u043B\u043E\u043C \u0443\u0436\u0435 \u043C\u0430\u043A\u0441\u0438\u043C\u0443\u043C ${MAX_PLAYERS} \u0438\u0433\u0440\u043E\u043A\u043E\u0432.`
          });
          return;
        }
        const existingNames = new Set(room.players.map((p) => p.name));
        const nextName = BOT_NAMES.find((n) => !existingNames.has(n)) || `\u0411\u043E\u0442 #${room.players.filter((p) => p.isBot).length + 1}`;
        const bot = {
          id: makeId(),
          name: nextName,
          seatIndex: room.players.length,
          connected: true,
          isHost: false,
          isBot: true,
          character: null,
          guessed: false,
          questionsAsked: 0,
          hintsUsed: 0,
          maxHints: room.maxHintsPerPlayer,
          score: 0,
          hasAssignedTarget: false,
          hints: [],
          askedHistory: [],
          qaHistory: [],
          ws: null
        };
        room.players.push(bot);
        pushChat(room, {
          senderId: "system",
          senderName: "\u041B\u043E\u0431\u0431\u0438",
          type: "system",
          text: `${bot.name} (\u0418\u0418) \u0441\u0435\u043B \u0437\u0430 \u0441\u0442\u043E\u043B.`
        });
        broadcastState(room);
        break;
      }
      case "remove_bot": {
        if (!actor.isHost || room.phase !== "LOBBY") return;
        const idx = room.players.findIndex((p) => p.id === msg.botId && p.isBot);
        if (idx === -1) return;
        const [removed] = room.players.splice(idx, 1);
        room.players.forEach((p, i) => {
          p.seatIndex = i;
        });
        pushChat(room, {
          senderId: "system",
          senderName: "\u041B\u043E\u0431\u0431\u0438",
          type: "system",
          text: `${removed.name} \u0443\u0431\u0440\u0430\u043D \u0441\u043E \u0441\u0442\u043E\u043B\u0430.`
        });
        broadcastState(room);
        break;
      }
      case "next_round": {
        if (!actor.isHost) return;
        if (room.turnTimer) {
          clearTimeout(room.turnTimer);
          room.turnTimer = null;
        }
        if (room.botTimer) {
          clearTimeout(room.botTimer);
          room.botTimer = null;
        }
        room.roundNumber += 1;
        room.phase = "LOBBY";
        room.currentTurnPlayerId = null;
        room.turnEndsAt = null;
        room.activeQuestion = null;
        room.pendingGuess = null;
        for (const p of room.players) {
          p.character = null;
          p.characterCategory = void 0;
          p.assignedBy = void 0;
          p.guessed = false;
          p.guessRank = void 0;
          p.questionsAsked = 0;
          p.hintsUsed = 0;
          p.hasAssignedTarget = false;
          p.hints = [];
          p.askedHistory = [];
          p.qaHistory = [];
        }
        pushChat(room, {
          senderId: "system",
          senderName: "\u041B\u043E\u0431\u0431\u0438",
          type: "system",
          text: `\u041F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0430 \u043A \u0440\u0430\u0443\u043D\u0434\u0443 ${room.roundNumber}.`
        });
        broadcastState(room);
        break;
      }
    }
  });
  ws.on("close", () => {
    if (!boundRoomCode || !boundPlayerId) return;
    const room = rooms.get(boundRoomCode);
    if (!room) return;
    const player = room.players.find((p) => p.id === boundPlayerId);
    if (!player) return;
    player.connected = false;
    player.ws = null;
    if (player.isHost) {
      const nextHost = room.players.find((p) => p.connected && p.id !== player.id);
      if (nextHost) {
        player.isHost = false;
        nextHost.isHost = true;
      }
    }
    broadcastState(room);
  });
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws" });
  app.use(express.json({ limit: "256kb" }));
  app.use("/api", (_req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, time: Date.now() });
  });
  app.post("/api/ai/characters", async (req, res) => {
    try {
      const { count = 2, category = "mix", exclude = [] } = req.body;
      const items = await generateCharactersWithAI(
        Math.min(Math.max(Number(count) || 1, 1), 10),
        category,
        Array.isArray(exclude) ? exclude : []
      );
      res.json({ characters: items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0418\u0418 \u043F\u0440\u0438 \u0433\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u0438 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435\u0439."
      });
    }
  });
  app.post("/api/ai/answer", async (req, res) => {
    try {
      const { character, question } = req.body;
      if (!character || !question) {
        res.status(400).json({ error: "\u041D\u0443\u0436\u043D\u044B character \u0438 question." });
        return;
      }
      const result = await answerQuestionWithAI(character, question);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0418\u0418 \u043F\u0440\u0438 \u043E\u0442\u0432\u0435\u0442\u0435 \u043D\u0430 \u0432\u043E\u043F\u0440\u043E\u0441."
      });
    }
  });
  app.post("/api/ai/hint", async (req, res) => {
    try {
      const { character, previousHints = [], askedQuestions = [] } = req.body;
      if (!character) {
        res.status(400).json({ error: "\u041D\u0443\u0436\u0435\u043D character." });
        return;
      }
      const hint = await generateHintWithAI(character, previousHints, askedQuestions);
      res.json({ hint });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0418\u0418 \u043F\u0440\u0438 \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u0438 \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0438."
      });
    }
  });
  app.post("/api/ai/verify-guess", async (req, res) => {
    try {
      const { character, guess } = req.body;
      if (!character || !guess) {
        res.status(400).json({ error: "\u041D\u0443\u0436\u043D\u044B character \u0438 guess." });
        return;
      }
      const result = await verifyGuessWithAI(character, guess);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0418\u0418 \u043F\u0440\u0438 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0435 \u043E\u0442\u0432\u0435\u0442\u0430."
      });
    }
  });
  const exportMap = {
    "index.html": path.resolve(__dirname, "cloudflare-deploy", "public", "index.html"),
    "styles.css": path.resolve(__dirname, "cloudflare-deploy", "public", "styles.css"),
    "app.js": path.resolve(__dirname, "cloudflare-deploy", "public", "app.js"),
    "worker.js": path.resolve(__dirname, "cloudflare-deploy", "worker.js"),
    "wrangler.toml": path.resolve(__dirname, "cloudflare-deploy", "wrangler.toml")
  };
  app.get("/api/cloudflare-files/:name", (req, res) => {
    const filePath = exportMap[req.params.name];
    if (!filePath) {
      res.status(404).json({ error: "\u0424\u0430\u0439\u043B \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D." });
      return;
    }
    res.download(filePath, req.params.name);
  });
  wss.on("connection", (ws) => {
    attachSocketToEngine(ws);
  });
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }
  const PORT = 3e3;
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Game server listening on http://0.0.0.0:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
