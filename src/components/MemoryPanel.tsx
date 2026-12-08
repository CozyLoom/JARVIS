import React, { useState } from 'react';
import { Brain, Plus, Trash2, UserCheck, Volume2 } from 'lucide-react';
import { MemoryCategory, MemoryItem, UserProfile } from '../types/jarvis';

interface MemoryPanelProps {
  profile: UserProfile;
  memories: MemoryItem[];
  onUpdateProfile: (next: UserProfile) => void;
  onAddMemory: (category: MemoryCategory, content: string) => void;
  onDeleteMemory: (id: string) => void;
  onClearAll: () => void;
}

const VOICE_OPTIONS = [
  { id: 'Charon', label: 'Charon (Calm British Butler)' },
  { id: 'Fenrir', label: 'Fenrir (Deep Resonant)' },
  { id: 'Puck', label: 'Puck (Crisp & Witty)' },
  { id: 'Kore', label: 'Kore (Warm & Clear)' },
  { id: 'Zephyr', label: 'Zephyr (Smooth Neutral)' },
];

export const MemoryPanel: React.FC<MemoryPanelProps> = ({
  profile,
  memories,
  onUpdateProfile,
  onAddMemory,
  onDeleteMemory,
  onClearAll,
}) => {
  const [nameInput, setNameInput] = useState(profile.name);
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [filter, setFilter] = useState<'all' | MemoryCategory>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({ ...profile, name: nameInput.trim() });
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    onAddMemory(newCategory, newContent.trim());
    setNewContent('');
  };

  const visibleMemories =
    filter === 'all' ? memories : memories.filter((m) => m.category === filter);

  return (
    <div className="space-y-4">
      {/* Identity & Voice Calibration */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0B1220]/90 p-4 space-y-4">
        <div className="flex items-center gap-2">
          <UserCheck className="h-4 w-4 text-cyan-400" />
          <h2 className="font-display text-base font-semibold text-slate-100">
            Identity & Voice Calibration
          </h2>
        </div>

        <form onSubmit={handleSaveName} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="How should JARVIS address you?"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none min-h-[42px]"
          />
          <button
            type="submit"
            className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors min-h-[42px] whitespace-nowrap cursor-pointer"
          >
            Save Name
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="flex flex-col gap-1.5 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
              JARVIS Voice Profile
            </span>
            <select
              value={profile.voiceName}
              onChange={(e) => onUpdateProfile({ ...profile, voiceName: e.target.value })}
              className="rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none min-h-[42px]"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-3.5 py-2.5">
            <div>
              <p className="text-sm font-medium text-slate-200">"Hey Jarvis" Wake Mode</p>
              <p className="text-xs text-slate-400">Listen for wake phrase while open</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={profile.wakeWordEnabled}
              onClick={() =>
                onUpdateProfile({ ...profile, wakeWordEnabled: !profile.wakeWordEnabled })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                profile.wakeWordEnabled
                  ? 'border-cyan-400 bg-cyan-500/30'
                  : 'border-slate-700 bg-slate-800'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition ${
                  profile.wakeWordEnabled ? 'translate-x-5 bg-cyan-300' : 'translate-x-0 bg-slate-400'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Add Memory */}
      <form
        onSubmit={handleAdd}
        className="rounded-xl border border-slate-800/90 bg-[#0B1220]/90 p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Persistent Memory Bank
            </h2>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {memories.length} stored
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
            className="rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none min-h-[42px]"
          >
            <option value="preference">Preference</option>
            <option value="fact">Fact</option>
            <option value="habit">Habit</option>
            <option value="note">Note</option>
          </select>
          <input
            type="text"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Teach JARVIS a preference, fact, or routine..."
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none min-h-[42px]"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-4 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 transition-colors min-h-[42px] whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Store
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1 rounded-lg bg-slate-950/80 p-1 border border-slate-800">
            {(['all', 'fact', 'preference', 'habit', 'note'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  filter === cat
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {memories.length > 0 && (
            <div>
              {confirmClear ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                    className="rounded-lg bg-rose-500/20 border border-rose-500/40 px-2.5 py-1 text-xs text-rose-200 hover:bg-rose-500/30 cursor-pointer"
                  >
                    Confirm Clear All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="text-xs text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>
          )}
        </div>
      </form>

      {/* Memory List */}
      {visibleMemories.length === 0 ? (
        <div className="rounded-xl border border-slate-800/80 bg-[#0B1220]/70 p-8 text-center text-sm text-slate-400">
          No memories stored yet. Tell JARVIS something to remember by voice or text.
        </div>
      ) : (
        <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800/90 bg-[#0B1220]/90">
          {visibleMemories.map((m) => (
            <div key={m.id} className="flex items-start justify-between gap-3 p-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-slate-100 leading-relaxed">{m.content}</p>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                  <span className="capitalize text-cyan-300/90">{m.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {new Date(m.createdAt).toLocaleDateString()}
                  </span>
                  {m.source && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{m.source}</span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="Delete memory"
                onClick={() => onDeleteMemory(m.id)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
