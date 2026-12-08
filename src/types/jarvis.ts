export type OrbState =
  | 'idle'
  | 'wake_standby'
  | 'listening'
  | 'thinking'
  | 'speaking';

export type HudTab = 'jarvis' | 'messages' | 'memory';

export type MemoryCategory = 'fact' | 'preference' | 'habit' | 'note';

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  createdAt: string;
  source?: 'voice' | 'chat' | 'manual';
}

export interface UserProfile {
  name: string;
  voiceName: string;
  wakeWordEnabled: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'jarvis';
  text: string;
  timestamp: string;
  via?: 'voice' | 'text';
  toolLogs?: string[];
}

export interface UiAction {
  type: 'save_memory' | 'delete_memory' | 'switch_tab';
  payload: Record<string, unknown>;
}
