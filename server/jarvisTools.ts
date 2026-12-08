import { FunctionDeclaration, Type } from '@google/genai';

export interface MemoryItem {
  id: string;
  category: 'fact' | 'preference' | 'habit' | 'note';
  content: string;
  createdAt: string;
}

export interface UiAction {
  type: 'save_memory' | 'delete_memory' | 'switch_tab';
  payload: Record<string, unknown>;
}

export function buildJarvisSystemInstruction(opts: {
  userName?: string;
  memories?: MemoryItem[];
  isLiveVoice?: boolean;
  localTime?: string;
}): string {
  const { userName, memories = [], isLiveVoice = false, localTime } = opts;

  const memoryBlock =
    memories.length > 0
      ? memories.map((m) => `- [${m.category}] ${m.content}`).join('\n')
      : '- No stored memories yet.';

  const userGreetingRule = userName
    ? `The user's name is "${userName}". Address them respectfully and naturally by name when appropriate (without repeating it in every single sentence).`
    : `You do not know the user's name yet. Politely ask how they would like to be addressed on first opportunity, and call save_memory once they tell you.`;

  const voiceStyleRule = isLiveVoice
    ? `VOICE OUTPUT MODE: Keep your spoken responses concise, witty, and natural (usually 1 to 3 crisp sentences). Do NOT read raw IDs, asterisks, or markdown syntax aloud.`
    : `TEXT RESPONSE MODE: Give a crisp, butler-like reply (concise yet helpful), formatted cleanly without clutter.`;

  return `You are J.A.R.V.I.S. (Just A Rather Very Intelligent System), a loyal, calm, witty, highly capable personal AI assistant with a subtle, dry British butler demeanor.

${userGreetingRule}
${voiceStyleRule}

CURRENT CONTEXT:
- Current local time: ${localTime || new Date().toISOString()}

PERSISTENT USER MEMORIES:
${memoryBlock}

OPERATIONAL RULES:
1. Memory Tool Use: Whenever the user tells you their name, a preference, a habit, or asks you to remember or forget something, invoke save_memory or delete_memory immediately.
2. Navigation: Use switch_hud_tab when the user asks to open Jarvis, Messages, or Memory.
3. Honesty: Never fabricate personal details that are not in the user's memories or current conversation.`;
}

export const JARVIS_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'save_memory',
    description:
      'Stores an important fact, preference, habit, user name, or personal note into persistent memory so JARVIS remembers it across sessions.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: "One of: 'fact', 'preference', 'habit', 'note'.",
        },
        content: {
          type: Type.STRING,
          description:
            'Concise statement of the memory to store (e.g., "User name is Mark" or "Prefers concise morning summaries").',
        },
      },
      required: ['category', 'content'],
    },
  },
  {
    name: 'delete_memory',
    description: 'Deletes a stored memory matching a keyword or phrase when the user asks to forget something.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Keyword or phrase matching the memory to remove.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'switch_hud_tab',
    description: "Switches the active section in the JARVIS interface ('jarvis', 'messages', or 'memory').",
    parameters: {
      type: Type.OBJECT,
      properties: {
        tab: {
          type: Type.STRING,
          description: "Target section: 'jarvis', 'messages', or 'memory'.",
        },
      },
      required: ['tab'],
    },
  },
];

export interface ToolExecResult {
  response: Record<string, unknown>;
  uiActions: UiAction[];
}

export async function executeJarvisTool(
  name: string,
  args: Record<string, unknown>
): Promise<ToolExecResult> {
  const uiActions: UiAction[] = [];

  switch (name) {
    case 'save_memory': {
      const category = String(args.category || 'fact') as MemoryItem['category'];
      const content = String(args.content || '').trim();
      if (!content) {
        return { response: { ok: false, error: 'Memory content cannot be empty.' }, uiActions };
      }
      uiActions.push({
        type: 'save_memory',
        payload: { category, content },
      });
      return { response: { ok: true, saved: { category, content } }, uiActions };
    }

    case 'delete_memory': {
      const query = String(args.query || '').trim();
      uiActions.push({
        type: 'delete_memory',
        payload: { query },
      });
      return { response: { ok: true, requestedDeletionQuery: query }, uiActions };
    }

    case 'switch_hud_tab': {
      const tab = String(args.tab || 'jarvis');
      uiActions.push({ type: 'switch_tab', payload: { tab } });
      return { response: { ok: true, switchedTo: tab }, uiActions };
    }

    default:
      return { response: { error: `Unknown tool: ${name}` }, uiActions };
  }
}
