import { GoogleGenAI } from '@google/genai';
import { CATEGORIES, type CategoryId, type VoteOption } from '../src/shared/protocol.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY не задан в настройках окружения сервера.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getCategoryLabel(category: CategoryId): string {
  return CATEGORIES.find((c) => c.id === category)?.label ?? 'Всё подряд';
}

export async function generateCharactersWithAI(
  count: number,
  category: CategoryId,
  excludeCharacters: string[] = []
): Promise<Array<{ name: string; tag: string }>> {
  const ai = getAiClient();
  const categoryName = getCategoryLabel(category);
  const excludeNote =
    excludeCharacters.length > 0
      ? `Не используй уже загаданных персонажей: ${excludeCharacters.slice(-30).join(', ')}.`
      : '';

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    store: false,
    generation_config: { thinking_level: 'low' },
    system_instruction:
      'Ты ведущий весёлой настольной игры «Кто я?» (Угадай себя). Придумывай узнаваемых, ярких и интересных персонажей на русском языке, которых реально отгадать вопросами «Да/Нет». Не используй малоизвестных людей.',
    input: `Сгенерируй ровно ${count} разных узнаваемых персонажей для категории «${categoryName}». ${excludeNote} Верни только JSON массив объектов с полями name (имя персонажа на русском, 1-3 слова) и tag (короткая рубрика, например «Кино», «История», «Игры»).`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Имя персонажа на русском языке' },
            tag: { type: 'string', description: 'Короткая категория персонажа' },
          },
          required: ['name', 'tag'],
        },
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('ИИ не вернул список персонажей.');
  }
  const parsed = JSON.parse(raw) as Array<{ name: string; tag: string }>;
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Некорректный формат ответа от ИИ при выборе персонажей.');
  }
  return parsed.slice(0, count);
}

export async function answerQuestionWithAI(
  character: string,
  question: string
): Promise<{ vote: VoteOption; note: string }> {
  const ai = getAiClient();

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    store: false,
    generation_config: { thinking_level: 'low' },
    system_instruction:
      'Ты честный ведущий игры «Кто я?». Игрок пытается угадать своего загаданного персонажа. Отвечай строго по фактам о персонаже: "yes" (Да), "no" (Нет) или "maybe" (Частично / Зависит от версии). НИКОГДА не называй имя персонажа и не раскрывай его напрямую в комментарии!',
    input: `Загаданный персонаж: «${character}». Вопрос игрока: «${question}». Ответь в JSON: vote ("yes" | "no" | "maybe") и короткий нейтральный комментарий на русском (до 6 слов, без спойлеров).`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          vote: { type: 'string', enum: ['yes', 'no', 'maybe'] },
          note: { type: 'string', description: 'Короткий комментарий без раскрытия имени' },
        },
        required: ['vote', 'note'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('ИИ не смог ответить на вопрос.');
  }
  const parsed = JSON.parse(raw) as { vote: VoteOption; note: string };
  return {
    vote: parsed.vote === 'yes' || parsed.vote === 'no' ? parsed.vote : 'maybe',
    note: (parsed.note || '').slice(0, 80),
  };
}

export async function generateHintWithAI(
  character: string,
  previousHints: string[],
  askedQuestions: string[]
): Promise<string> {
  const ai = getAiClient();

  const prev =
    previousHints.length > 0
      ? `Уже данные подсказки (не повторяй их): ${previousHints.join(' | ')}.`
      : '';
  const qs =
    askedQuestions.length > 0
      ? `Игрок уже спрашивал: ${askedQuestions.slice(-6).join('; ')}.`
      : '';

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    store: false,
    generation_config: { thinking_level: 'low' },
    system_instruction:
      'Ты ведущий игры «Кто я?». Дай игроку одну умную, полезную, но НЕ очевидную подсказку о его персонаже на русском языке (1 короткое предложение, до 16 слов). Категорически запрещено называть имя, фамилию, псевдоним персонажа или прямую первую букву.',
    input: `Персонаж: «${character}». ${prev} ${qs} Сформулируй новую подсказку в JSON.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          hint: { type: 'string', description: 'Короткая подсказка без спойлеров' },
        },
        required: ['hint'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('ИИ не смог придумать подсказку.');
  }
  const parsed = JSON.parse(raw) as { hint: string };
  return (parsed.hint || '').trim();
}

export async function verifyGuessWithAI(
  secretCharacter: string,
  playerGuess: string
): Promise<{ matched: boolean; explanation: string }> {
  const normSecret = secretCharacter.trim().toLowerCase().replace(/ё/g, 'е');
  const normGuess = playerGuess.trim().toLowerCase().replace(/ё/g, 'е');
  if (normSecret === normGuess) {
    return { matched: true, explanation: 'Точное попадание!' };
  }

  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    store: false,
    generation_config: { thinking_level: 'low' },
    system_instruction:
      'Ты судья игры «Кто я?». Сравни загаданного персонажа и догадку игрока. Считай совпадением, если игрок назвал того же персонажа (например, "Тони Старк" и "Железный человек", "Гарри" и "Гарри Поттер", "Шерлок" и "Шерлок Холмс", допустимы мелкие опечатки). Но не засчитывай слишком общие ответы ("какой-то супергерой").',
    input: `Загадано: «${secretCharacter}». Догадка игрока: «${playerGuess}». Ответь JSON: matched (boolean) и explanation (коротко до 8 слов, не раскрывая правильного ответа если matched=false!).`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          matched: { type: 'boolean' },
          explanation: { type: 'string' },
        },
        required: ['matched', 'explanation'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    return { matched: false, explanation: 'Не совпало' };
  }
  const parsed = JSON.parse(raw) as { matched: boolean; explanation: string };
  return {
    matched: Boolean(parsed.matched),
    explanation: (parsed.explanation || '').trim(),
  };
}

export async function decideBotMoveWithAI(
  qaHistory: Array<{ question: string; answer: string }>,
  hints: string[],
  questionsAsked: number
): Promise<{ action: 'ask' | 'guess'; text: string }> {
  const ai = getAiClient();

  const historyText =
    qaHistory.length > 0
      ? qaHistory.map((item, i) => `${i + 1}. «${item.question}» -> ${item.answer}`).join('\n')
      : 'Вопросов ещё не было.';
  const hintsText =
    hints.length > 0 ? `Подсказки: ${hints.join(' | ')}` : '';

  const mustGuessNote =
    questionsAsked >= 6
      ? 'Ты уже задал достаточно вопросов — если есть сильная версия, выбери action="guess" и назови персонажа.'
      : 'Если ещё мало информации (меньше 3 вопросов), обязательно выбери action="ask" и задай сужающий вопрос на Да/Нет.';

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    store: false,
    generation_config: { thinking_level: 'low' },
    system_instruction:
      'Ты игрок-бот в настольной игре «Кто я?». Ты НЕ знаешь своего персонажа и пытаешься логически отгадать его по ответам. Говори на русском языке. Возвращай JSON {action: "ask"|"guess", text: string}.',
    input: `История твоих вопросов и ответов:\n${historyText}\n${hintsText}\n${mustGuessNote}\nЕсли action="ask", задай 1 короткий вопрос на Да/Нет (не повторяй прошлые). Если action="guess", назови имя персонажа (1-3 слова).`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['ask', 'guess'] },
          text: { type: 'string' },
        },
        required: ['action', 'text'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('Бот не смог выбрать ход.');
  }
  const parsed = JSON.parse(raw) as { action: 'ask' | 'guess'; text: string };
  return {
    action: parsed.action === 'guess' ? 'guess' : 'ask',
    text: (parsed.text || 'Я человек?').trim().slice(0, 140),
  };
}
