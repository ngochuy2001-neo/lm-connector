"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Role = "user" | "assistant";

interface Message {
  id: string;
  role: Role;
  content: string;
  createdAt: string;
}

interface ChatHistory {
  id: string;
  title: string;
  createdAt: string;
  messages: Message[];
}

interface SystemPreset {
  id: string;
  name: string;
  prompt: string;
  createdAt: string;
}

interface ModelInfo {
  id: string;
  type?: string;
  publisher?: string;
  arch?: string;
  compatibility_type?: string;
  quantization?: string;
  state?: string;
  max_context_length?: number;
}

const DEFAULT_BASE = "http://localhost:1234";
const DEFAULT_MODEL = "granite-3.0-2b-instruct";
const STORAGE_KEY = "lmstudio-chats";
const ACTIVE_CHAT_KEY = "lmstudio-active-chat";
const SETTINGS_KEY = "lmstudio-settings";
const PRESET_KEY = "lmstudio-system-presets";

const generateId = () => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

const extractChunkContent = (raw: string): string | null => {
  try {
    const json = JSON.parse(raw);
    const choice = json?.choices?.[0];
    if (!choice) return null;
    if ("delta" in choice) {
      return choice.delta?.content ?? null;
    }
    return choice.message?.content ?? null;
  } catch (error) {
    console.error("Không thể parse chunk:", error);
    return null;
  }
};

export default function Home() {
  const [chats, setChats] = useState<ChatHistory[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [linkInput, setLinkInput] = useState("http://localhost");
  const [portInput, setPortInput] = useState("1234");
  const [resolvedBase, setResolvedBase] = useState(DEFAULT_BASE);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [systemPresets, setSystemPresets] = useState<SystemPreset[]>([]);
  const [presetNameInput, setPresetNameInput] = useState("");
  const [presetStatus, setPresetStatus] = useState<string | null>(null);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [modelStatus, setModelStatus] = useState<string | null>(null);
  const [loadingModelIds, setLoadingModelIds] = useState<string[]>([]);
  const [isModelPanelOpen, setIsModelPanelOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [editingMessage, setEditingMessage] = useState<{
    chatId: string;
    messageId: string;
  } | null>(null);
  const [messageDraft, setMessageDraft] = useState("");
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const rawChats = localStorage.getItem(STORAGE_KEY);
      if (rawChats) {
        const parsed: ChatHistory[] = JSON.parse(rawChats);
        setChats(parsed);
      }
      const storedActive = localStorage.getItem(ACTIVE_CHAT_KEY);
      if (storedActive) {
        setActiveChatId(storedActive);
      }

      const rawSettings = localStorage.getItem(SETTINGS_KEY);
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings) as {
          link?: string;
          port?: string;
          base?: string;
          systemPrompt?: string;
        };
        if (parsed.link) {
          setLinkInput(parsed.link);
        }
        if (typeof parsed.port === "string") {
          setPortInput(parsed.port);
        }
        if (parsed.base) {
          setResolvedBase(parsed.base);
        }
        if (typeof parsed.systemPrompt === "string") {
          setSystemPrompt(parsed.systemPrompt);
        }
      }

      const rawPresets = localStorage.getItem(PRESET_KEY);
      if (rawPresets) {
        const parsedPresets: SystemPreset[] = JSON.parse(rawPresets);
        setSystemPresets(parsedPresets);
      }
    } catch (error) {
      console.error("Không thể load lịch sử:", error);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
    } catch (error) {
      console.error("Không thể lưu lịch sử:", error);
    }
  }, [chats]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (activeChatId) {
      localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId);
    } else {
      localStorage.removeItem(ACTIVE_CHAT_KEY);
    }
  }, [activeChatId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(PRESET_KEY, JSON.stringify(systemPresets));
    } catch (error) {
      console.error("Không thể lưu preset:", error);
    }
  }, [systemPresets]);

  const activeChat = useMemo(
    () => chats.find((chat) => chat.id === activeChatId) ?? null,
    [chats, activeChatId],
  );

  const upsertChatWithMessage = (chatId: string, message: Message) => {
    setChats((prev) => {
      const exists = prev.some((chat) => chat.id === chatId);
      const baseList = exists
        ? prev
        : [
            {
              id: chatId,
              title: `Cuộc trò chuyện ${prev.length + 1}`,
              createdAt: new Date().toISOString(),
              messages: [],
            },
            ...prev,
          ];

      return baseList.map((chat) =>
        chat.id === chatId
          ? { ...chat, messages: [...chat.messages, message] }
          : chat,
      );
    });
  };

  const handleDeleteMessage = (chatId: string, messageId: string) => {
    setChats((prev) =>
      prev.map((chat) =>
        chat.id === chatId
          ? {
              ...chat,
              messages: chat.messages.filter((message) => message.id !== messageId),
            }
          : chat,
      ),
    );
    if (
      editingMessage &&
      editingMessage.chatId === chatId &&
      editingMessage.messageId === messageId
    ) {
      setEditingMessage(null);
      setMessageDraft("");
    }
  };

  const handleCopyMessage = async (content: string) => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
        setStatus("Đã sao chép tin nhắn.");
      } else {
        setStatus("Trình duyệt không hỗ trợ sao chép tự động.");
      }
    } catch (error) {
      console.error("Không thể copy:", error);
      setStatus("Không thể sao chép tin nhắn.");
    }
  };

  const handleStartEditMessage = (
    chatId: string,
    messageId: string,
    currentContent: string,
  ) => {
    setEditingMessage({ chatId, messageId });
    setMessageDraft(currentContent);
  };

  const handleCancelEditMessage = () => {
    setEditingMessage(null);
    setMessageDraft("");
  };

  const handleSaveMessageEdit = () => {
    if (!editingMessage) return;
    const trimmed = messageDraft.trim();
    if (!trimmed) {
      setStatus("Nội dung tin nhắn không được để trống.");
      return;
    }
    updateMessageContent(
      editingMessage.chatId,
      editingMessage.messageId,
      () => trimmed,
    );
    setEditingMessage(null);
    setMessageDraft("");
    setStatus("Đã cập nhật tin nhắn.");
  };

  const handleSelectChat = (chatId: string) => {
    setActiveChatId(chatId);
    setStatus(null);
  };

  const handleDeleteChat = (chatId: string) => {
    setChats((prev) => {
      const filtered = prev.filter((chat) => chat.id !== chatId);
      if (activeChatId === chatId) {
        setActiveChatId(filtered[0]?.id ?? null);
      }
      return filtered;
    });
  };

  const handleClearAllChats = () => {
    setChats([]);
    setActiveChatId(null);
    setStatus("Đã xóa toàn bộ lịch sử.");
  };

  const handleSavePreset = () => {
    const trimmedPrompt = systemPrompt.trim();
    const trimmedName = presetNameInput.trim();
    if (!trimmedPrompt) {
      setPresetStatus("Vui lòng nhập system prompt trước khi lưu.");
      return;
    }
    if (!trimmedName) {
      setPresetStatus("Tên preset không được để trống.");
      return;
    }

    setSystemPresets((prev) => {
      const existingIndex = prev.findIndex(
        (preset) => preset.name.toLowerCase() === trimmedName.toLowerCase(),
      );
      if (existingIndex >= 0) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          prompt: trimmedPrompt,
          createdAt: new Date().toISOString(),
        };
        return updated;
      }
      return [
        {
          id: generateId(),
          name: trimmedName,
          prompt: trimmedPrompt,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ];
    });
    setPresetNameInput("");
    setPresetStatus(`Đã lưu preset "${trimmedName}".`);
  };

  const handleStartEditTitle = (chat: ChatHistory) => {
    setEditingTitleId(chat.id);
    setTitleDraft(chat.title);
  };

  const handleSaveTitle = (chatId: string) => {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setStatus("Tiêu đề không được để trống.");
      return;
    }
    setChats((prev) =>
      prev.map((chat) =>
        chat.id === chatId ? { ...chat, title: trimmed } : chat,
      ),
    );
    setEditingTitleId(null);
    setTitleDraft("");
    setStatus("Đã cập nhật tiêu đề.");
  };

  const handleCancelEditTitle = () => {
    setEditingTitleId(null);
    setTitleDraft("");
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = systemPresets.find((item) => item.id === presetId);
    if (!preset) return;
    setSystemPrompt(preset.prompt);
    setPresetStatus(`Đã áp dụng preset "${preset.name}".`);
  };

  const handleDeletePreset = (presetId: string) => {
    setSystemPresets((prev) => prev.filter((item) => item.id !== presetId));
    setPresetStatus("Đã xóa preset.");
  };

  const handleNewChat = () => {
    const newId = generateId();
    setChats((prev) => [
      {
        id: newId,
        title: `Cuộc trò chuyện ${prev.length + 1}`,
        createdAt: new Date().toISOString(),
        messages: [],
      },
      ...prev,
    ]);
    setActiveChatId(newId);
    setStatus(null);
  };

  const handleSaveSettings = () => {
    const trimmedLink = linkInput.trim() || "http://localhost";
    const sanitizedLink = trimmedLink.replace(/\/$/, "");
    const trimmedPort = portInput.trim();
    const trimmedSystemPrompt = systemPrompt.trim();
    const base =
      trimmedPort.length > 0
        ? `${sanitizedLink}:${trimmedPort}`
        : sanitizedLink || DEFAULT_BASE;
    setResolvedBase(base);
    setIsSettingsOpen(false);
    setStatus(`Đã lưu endpoint: ${base}`);

    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(
          SETTINGS_KEY,
          JSON.stringify({
            link: sanitizedLink,
            port: trimmedPort,
            base,
            systemPrompt: trimmedSystemPrompt,
          }),
        );
      } catch (error) {
        console.error("Không thể lưu cài đặt:", error);
      }
    }
  };

  const sanitizedBaseUrl = resolvedBase.replace(/\/$/, "");
  const endpointUrl = `${sanitizedBaseUrl}/api/v0/chat/completions`;
  const modelsEndpoint = `${sanitizedBaseUrl}/api/v0/models`;

  const setModelLoadingState = (modelId: string, isLoading: boolean) => {
    setLoadingModelIds((prev) => {
      if (isLoading) {
        return prev.includes(modelId) ? prev : [...prev, modelId];
      }
      return prev.filter((id) => id !== modelId);
    });
  };

  const fetchModels = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!modelsEndpoint) return;
      if (!options?.silent) {
        setModelStatus("Đang tải danh sách model...");
      }
      setIsFetchingModels(true);
      try {
        const response = await fetch(modelsEndpoint);
        if (!response.ok) {
          throw new Error(`Lỗi ${response.status}: ${response.statusText}`);
        }
        const data = await response.json();
        setModels(Array.isArray(data?.data) ? data.data : []);
        if (!options?.silent) {
          setModelStatus("Đã cập nhật danh sách model.");
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Không thể tải model.";
        setModelStatus(message);
      } finally {
        setIsFetchingModels(false);
      }
    },
    [modelsEndpoint],
  );

  useEffect(() => {
    fetchModels({ silent: true });
  }, [fetchModels]);

  useEffect(() => {
    const container = chatContainerRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [activeChat?.messages.length]);

  const handleRefreshModels = () => {
    fetchModels();
  };

  const handleLoadModel = async (modelId: string) => {
    setModelLoadingState(modelId, true);
    setModelStatus(`Đang gửi yêu cầu load model ${modelId}...`);
    try {
      const response = await fetch(
        `${modelsEndpoint}/${encodeURIComponent(modelId)}/load`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        },
      );
      if (!response.ok) {
        throw new Error(`Lỗi ${response.status}: ${response.statusText}`);
      }
      setModelStatus(`Đã gửi yêu cầu load cho ${modelId}.`);
      await fetchModels({ silent: true });
    } catch (error) {
      const message =
        error instanceof Error
          ? `Không thể load ${modelId}: ${error.message}`
          : "Không thể load model.";
      setModelStatus(message);
    } finally {
      setModelLoadingState(modelId, false);
    }
  };

  const updateMessageContent = (
    chatId: string,
    messageId: string,
    updater: (current: string) => string,
  ) => {
    setChats((prev) =>
      prev.map((chat) =>
        chat.id === chatId
          ? {
              ...chat,
              messages: chat.messages.map((message) =>
                message.id === messageId
                  ? { ...message, content: updater(message.content) }
                  : message,
              ),
            }
          : chat,
      ),
    );
  };

  const adjustTextareaHeight = () => {
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
      inputRef.current.style.height = `${inputRef.current.scrollHeight}px`;
    }
  };

  useEffect(() => {
    adjustTextareaHeight();
  }, [input]);

  const handleInputChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(event.target.value);
    adjustTextareaHeight();
  };

  const handleSendMessage = async () => {
    if (!input.trim()) return;
    const text = input.trim();
    setInput("");
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
    }
    const chatId = activeChatId ?? generateId();
    upsertChatWithMessage(chatId, {
      id: generateId(),
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    });
    setActiveChatId(chatId);

    const baseMessages =
      chats.find((chat) => chat.id === chatId)?.messages ?? [];
    const pendingHistory: Message[] = [
      ...baseMessages,
      {
        id: "pending-user",
        role: "user",
        content: text,
        createdAt: new Date().toISOString(),
      },
    ];

    setIsSending(true);
    setStatus("Đang gửi yêu cầu...");

    const assistantMessageId = generateId();
    upsertChatWithMessage(chatId, {
      id: assistantMessageId,
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
    });

    try {
      const response = await fetch(endpointUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: DEFAULT_MODEL,
          messages: [
            ...(systemPrompt.trim()
              ? [{ role: "system", content: systemPrompt.trim() }]
              : []),
            ...pendingHistory.map((message) => ({
              role: message.role,
              content: message.content,
            })),
          ],
          temperature: 0.7,
          stream: true,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Lỗi ${response.status}: ${response.statusText}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let finished = false;

      while (!finished) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const part of parts) {
          const trimmed = part.trim();
          if (!trimmed || !trimmed.startsWith("data:")) continue;

          const payload = trimmed.replace(/^data:\s*/, "");
          if (payload === "[DONE]") {
            finished = true;
            break;
          }

          const chunkContent = extractChunkContent(payload);
          if (!chunkContent) continue;

          updateMessageContent(chatId, assistantMessageId, (current) => {
            const next = current + chunkContent;
            return next;
          });
        }
      }
      setStatus("Nhận phản hồi stream thành công.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Lỗi không xác định.";
      setStatus(message);
      updateMessageContent(chatId, assistantMessageId, () => {
        return `Không thể lấy phản hồi: ${message}`;
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-100 p-0 text-zinc-900 sm:p-0">
      <div className="mx-auto flex min-h-screen w-full flex-col lg:max-w-6xl lg:flex-row">
        <aside className="hidden w-64 flex-col gap-4 border-r border-zinc-200 bg-white p-4 lg:flex">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Chat History</h2>
            <div className="flex gap-1">
              <button
                onClick={handleNewChat}
                className="rounded-full border border-zinc-200 px-3 py-1 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
              >
                Mới
              </button>
              <button
                onClick={handleClearAllChats}
                className="rounded-full border border-red-200 px-3 py-1 text-sm font-medium text-red-500 transition hover:bg-red-100 cursor-pointer"
              >
                Xóa
              </button>
            </div>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto">
            {chats.length === 0 && (
              <p className="text-sm text-zinc-500">
                Chưa có cuộc trò chuyện nào.
              </p>
            )}
            {chats.map((chat) => (
              <div
                key={chat.id}
                className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
                  chat.id === activeChatId
                    ? "border-blue-500 bg-blue-50 text-blue-900"
                    : "border-transparent bg-zinc-50 hover:border-zinc-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    onClick={() => handleSelectChat(chat.id)}
                    className="flex-1 rounded-lg text-left transition hover:bg-white cursor-pointer"
                  >
                    {editingTitleId === chat.id ? (
                      <div className="space-y-2">
                        <input
                          value={titleDraft}
                          onChange={(event) => setTitleDraft(event.target.value)}
                          className="w-full rounded-lg border border-blue-200 px-2 py-1 text-sm focus:border-blue-500 focus:outline-none"
                        />
                        <div className="flex gap-2 text-xs">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleSaveTitle(chat.id);
                            }}
                            className="rounded-full bg-blue-600 px-2 py-1 font-semibold text-white transition hover:bg-blue-500 cursor-pointer"
                          >
                            Lưu
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleCancelEditTitle();
                            }}
                            className="rounded-full border border-zinc-200 px-2 py-1 font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="font-semibold">{chat.title}</p>
                        <p className="text-xs text-zinc-500">
                          {new Date(chat.createdAt).toLocaleString()}
                        </p>
                        <p className="mt-1 line-clamp-2 text-xs text-zinc-600">
                          {chat.messages.at(-1)?.content ?? "Trống"}
                        </p>
                      </>
                    )}
                  </button>
                  {editingTitleId !== chat.id && (
                    <button
                      onClick={(event) => {
                        event.stopPropagation();
                        handleStartEditTitle(chat);
                      }}
                      className="rounded-full border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
                    >
                      Sửa
                    </button>
                  )}
                </div>
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      handleDeleteChat(chat.id);
                    }}
                    className="rounded-full border border-red-100 px-2 py-1 text-xs font-medium text-red-500 transition hover:bg-red-100 cursor-pointer"
                  >
                    Xóa
                  </button>
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section className="flex flex-1 flex-col bg-white lg:px-6 lg:py-6">
          <header className="mb-4 flex flex-col gap-3 border-b border-zinc-200 px-4 py-4 shadow-md sm:px-6 md:flex-row md:items-center md:justify-between lg:border-none lg:px-0 lg:py-0 lg:shadow-none">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold text-zinc-900">
                LM Studio Chat
              </h1>
              <p className="text-sm text-zinc-500">
                Gửi yêu cầu tới REST API v0 theo hướng dẫn của LM Studio.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setIsHistoryOpen(true)}
                className="rounded-full border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer lg:hidden"
              >
                History
              </button>
              <button
                onClick={() => setIsModelPanelOpen(true)}
                className="rounded-full border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
              >
                Models
              </button>
              <button
                onClick={() => setIsSettingsOpen(true)}
                className="rounded-full border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
              >
                Cài đặt
              </button>
            </div>
          </header>
          {/* Model panel moved to modal */}

          <div
            ref={chatContainerRef}
            className="flex-1 overflow-y-auto bg-zinc-50 px-4 py-4 sm:px-6 lg:rounded-2xl lg:border lg:border-zinc-200"
          >
            {activeChat && activeChat.messages.length > 0 ? (
              <div className="space-y-4">
                {activeChat.messages.map((message) => (
                  <div
                    key={message.id}
                    className={`flex w-full flex-col gap-2 ${
                      message.role === "user"
                        ? "items-end text-right"
                        : "items-start"
                    }`}
                  >
                    {editingMessage &&
                    editingMessage.chatId === activeChat.id &&
                    editingMessage.messageId === message.id ? (
                      <div className="w-full max-w-[80%] rounded-2xl border border-blue-300 bg-white p-3 text-sm shadow-sm">
                        <textarea
                          value={messageDraft}
                          onChange={(event) => setMessageDraft(event.target.value)}
                          rows={3}
                          className="w-full resize-none rounded-xl border border-zinc-200 p-2 text-sm focus:border-blue-500 focus:outline-none"
                        />
                        <div className="mt-2 flex justify-end gap-2 text-xs">
                          <button
                            type="button"
                            onClick={handleSaveMessageEdit}
                            className="rounded-full bg-blue-600 px-3 py-1 font-semibold text-white transition hover:bg-blue-500 cursor-pointer"
                          >
                            Lưu
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelEditMessage}
                            className="rounded-full border border-zinc-200 px-3 py-1 font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm leading-relaxed ${
                          message.role === "user"
                            ? "bg-blue-600 text-white"
                            : "bg-white text-zinc-800 shadow"
                        }`}
                      >
                        <p className="font-semibold">
                          {message.role === "user" ? "Bạn" : "Assistant"}
                        </p>
                        <p className="whitespace-pre-wrap">{message.content}</p>
                      </div>
                    )}
                    <div className="flex flex-row flex-wrap gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(message.content)}
                        className="rounded-full border border-zinc-200 px-3 py-1 font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleStartEditMessage(
                            activeChat.id,
                            message.id,
                            message.content,
                          )
                        }
                        className="rounded-full border border-blue-200 px-3 py-1 font-medium text-blue-600 transition hover:bg-blue-50 cursor-pointer"
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMessage(activeChat.id, message.id)}
                        className="rounded-full border border-red-200 px-3 py-1 font-medium text-red-500 transition hover:bg-red-50 cursor-pointer"
                      >
                        Xóa
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-zinc-500">
                Hãy bắt đầu cuộc trò chuyện mới.
              </div>
            )}
          </div>

          <div className="sticky bottom-0 left-0 right-0 border-t border-zinc-200 bg-white px-4 py-4 shadow-lg sm:px-6">
            <div className="space-y-2">
              <div className="flex flex-row gap-2 items-end">
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={input}
                  onChange={handleInputChange}
                  placeholder="Nhập tin nhắn..."
                  className="min-h-[3rem] max-h-48 flex-1 resize-none rounded-2xl border border-zinc-200 bg-white p-3 text-sm focus:border-blue-500 focus:outline-none overflow-y-auto"
                />
                <button
                  onClick={handleSendMessage}
                  disabled={isSending || !input.trim()}
                  className="h-12 w-24 rounded-2xl bg-blue-600 text-sm font-semibold text-white transition hover:bg-blue-500 cursor-pointer disabled:cursor-not-allowed disabled:bg-blue-300 sm:w-32 sm:h-12"
                >
                  {isSending ? "Đang gửi..." : "Gửi"}
                </button>
              </div>
              {status && <p className="text-xs text-zinc-500">{status}</p>}
            </div>
          </div>
        </section>
      </div>

      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-zinc-900">
              Thiết lập Endpoint
            </h2>
            <p className="mt-1 text-sm text-zinc-500">
              Nhập link, port và system prompt để đính kèm khi gửi tới LM Studio
              REST API. Nếu bỏ trống port, hệ thống giữ nguyên link đã có.
            </p>

            <div className="mt-4 space-y-4">
              <div>
                <label className="text-sm font-medium text-zinc-800">
                  Link
                </label>
                <input
                  value={linkInput}
                  onChange={(event) => setLinkInput(event.target.value)}
                  placeholder="http://localhost"
                  className="mt-1 w-full rounded-xl border border-zinc-200 p-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-zinc-800">Port</label>
                <input
                  value={portInput}
                  onChange={(event) => setPortInput(event.target.value)}
                  placeholder="1234"
                  className="mt-1 w-full rounded-xl border border-zinc-200 p-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-zinc-800">
                  System Prompt
                </label>
                <textarea
                  rows={4}
                  value={systemPrompt}
                  onChange={(event) => setSystemPrompt(event.target.value)}
                  placeholder="Nhập hướng dẫn chung cho assistant..."
                  className="mt-1 w-full rounded-xl border border-zinc-200 p-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-6 rounded-2xl border border-zinc-200 p-4">
              <div className="flex flex-col gap-2 md:flex-row md:items-end">
                <div className="flex-1">
                  <label className="text-sm font-medium text-zinc-800">
                    Tên preset
                  </label>
                  <input
                    value={presetNameInput}
                    onChange={(event) => setPresetNameInput(event.target.value)}
                    placeholder="Ví dụ: Trợ lý thân thiện"
                    className="mt-1 w-full rounded-xl border border-zinc-200 p-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
              <button
                onClick={handleSavePreset}
                className="mt-3 w-full rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-500 cursor-pointer md:mt-0 md:w-auto"
              >
                  Lưu preset
                </button>
              </div>
              {presetStatus && (
                <p className="mt-2 text-xs text-zinc-500">{presetStatus}</p>
              )}

              <div className="mt-4 space-y-3">
                {systemPresets.length === 0 && (
                  <p className="text-sm text-zinc-500">
                    Chưa có preset nào. Hãy lưu system prompt hiện tại để tái sử
                    dụng nhanh.
                  </p>
                )}
                {systemPresets.map((preset) => (
                  <div
                    key={preset.id}
                    className="rounded-xl border border-zinc-200 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold">{preset.name}</p>
                        <p className="text-xs text-zinc-500">
                          {new Date(preset.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleApplyPreset(preset.id)}
                          className="rounded-full border border-blue-200 px-3 py-1 text-xs font-medium text-blue-600 transition hover:bg-blue-50 cursor-pointer"
                        >
                          Áp dụng
                        </button>
                        <button
                          onClick={() => handleDeletePreset(preset.id)}
                          className="rounded-full border border-red-200 px-3 py-1 text-xs font-medium text-red-500 transition hover:bg-red-100 cursor-pointer"
                        >
                          Xóa
                        </button>
                      </div>
                    </div>
                    <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-xs text-zinc-600">
                      {preset.prompt}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="rounded-full border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
              >
                Hủy
              </button>
              <button
                onClick={handleSaveSettings}
                className="rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-500 cursor-pointer"
              >
                Lưu
              </button>
            </div>
          </div>
        </div>
      )}

      {isModelPanelOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 px-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-xl font-semibold text-zinc-900">
                  Danh sách model
                </h2>
                <p className="text-sm text-zinc-500">
                  Lấy từ endpoint GET /api/v0/models.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handleRefreshModels}
                  className="rounded-full border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 cursor-pointer"
                >
                  Làm mới
                </button>
                <button
                  onClick={() => setIsModelPanelOpen(false)}
                  className="rounded-full border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
            {modelStatus && (
              <p className="mt-2 text-xs text-zinc-500">{modelStatus}</p>
            )}
            <div className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto pr-2">
              {isFetchingModels && models.length === 0 && (
                <p className="text-sm text-zinc-500">Đang tải danh sách...</p>
              )}
              {!isFetchingModels && models.length === 0 && (
                <p className="text-sm text-zinc-500">
                  Không tìm thấy model nào. Hãy kiểm tra lại server LM Studio.
                </p>
              )}
              {models.map((model) => {
                const isLoaded = model.state === "loaded";
                const isLoading = loadingModelIds.includes(model.id);
                return (
                  <div
                    key={model.id}
                    className="rounded-xl border border-zinc-200 p-3 text-sm"
                  >
                    <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                      <div>
                        <p className="font-semibold">{model.id}</p>
                        <p className="text-xs text-zinc-500">
                          {model.type ?? "unknown"} · {model.publisher ?? "N/A"} ·{" "}
                          {model.arch ?? "arch?"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            isLoaded
                              ? "bg-green-100 text-green-700"
                              : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {isLoaded ? "Đã load" : model.state ?? "Chưa load"}
                        </span>
                        <button
                          onClick={() => handleLoadModel(model.id)}
                          disabled={isLoaded || isLoading}
                          className="rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 cursor-pointer disabled:cursor-not-allowed disabled:bg-blue-300"
                        >
                          {isLoaded
                            ? "Đang chạy"
                            : isLoading
                              ? "Đang load..."
                              : "Load model"}
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 grid gap-2 text-xs text-zinc-500 sm:grid-cols-2">
                      <p>Quant: {model.quantization ?? "N/A"}</p>
                      <p>Tương thích: {model.compatibility_type ?? "N/A"}</p>
                      <p>
                        Context:{" "}
                        {model.max_context_length
                          ? `${model.max_context_length.toLocaleString()} tokens`
                          : "N/A"}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {isHistoryOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 px-4 lg:hidden">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-semibold text-zinc-900">
                Chat History
              </h2>
              <button
                onClick={() => setIsHistoryOpen(false)}
                className="rounded-full border border-zinc-200 px-3 py-1 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                onClick={handleNewChat}
                className="flex-1 rounded-full border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 cursor-pointer"
              >
                Mới
              </button>
              <button
                onClick={handleClearAllChats}
                className="flex-1 rounded-full border border-red-200 px-4 py-2 text-sm font-medium text-red-500 transition hover:bg-red-100 cursor-pointer"
              >
                Xóa tất cả
              </button>
            </div>
            <div className="mt-4 max-h-[60vh] space-y-2 overflow-y-auto pr-2">
              {chats.length === 0 && (
                <p className="text-sm text-zinc-500">Chưa có cuộc trò chuyện.</p>
              )}
              {chats.map((chat) => (
                <div
                  key={chat.id}
                  className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
                    chat.id === activeChatId
                      ? "border-blue-500 bg-blue-50 text-blue-900"
                      : "border-transparent bg-zinc-50 hover:border-zinc-200"
                  }`}
                >
                  <button
                    onClick={() => {
                      handleSelectChat(chat.id);
                      setIsHistoryOpen(false);
                    }}
                    className="w-full text-left"
                  >
                    <p className="font-semibold">{chat.title}</p>
                    <p className="text-xs text-zinc-500">
                      {new Date(chat.createdAt).toLocaleString()}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-zinc-600">
                      {chat.messages.at(-1)?.content ?? "Trống"}
                    </p>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
