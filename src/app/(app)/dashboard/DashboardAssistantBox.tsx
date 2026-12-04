"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, CornerDownLeft, AtSign, FileText, Mic, MicOff, Paperclip, X } from "lucide-react";
import MentionTextarea from "@/components/chat/MentionTextarea";
import type { ChatMention } from "@/lib/global-search";
import styles from "./DashboardAssistantBox.module.css";

const MAX_FILES = 3;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const ACCEPTED_FILES = ".pdf,.docx,.xlsx,.xls,.csv,.txt,application/pdf,text/plain,text/csv";

type SpeechResult = { 0: { transcript: string }; length: number };
type SpeechRecognitionEventLike = Event & { results: ArrayLike<SpeechResult> };
type SpeechRecognitionErrorLike = Event & { error?: string };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

export default function DashboardAssistantBox({
  onSubmit,
  dossierId,
  inputId = "dashboard-assistant-prompt",
  compact = false,
  disabled = false,
  guestMode = false,
  squareSendButton = false,
  chatPanel = false,
  placeholder = "Je veux… Tapez @ pour sélectionner une donnée",
}: {
  onSubmit?: (prompt: string, attachments: File[], mentions: ChatMention[]) => void;
  dossierId?: string;
  inputId?: string;
  compact?: boolean;
  disabled?: boolean;
  guestMode?: boolean;
  squareSendButton?: boolean;
  chatPanel?: boolean;
  placeholder?: string;
} = {}) {
  const [prompt, setPrompt] = useState("");
  const [mentions, setMentions] = useState<ChatMention[]>([]);
  const [listening, setListening] = useState(false);
  const [dictationError, setDictationError] = useState("");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [attachmentError, setAttachmentError] = useState("");
  const [mentionPickerRequest, setMentionPickerRequest] = useState(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recognitionBase = useRef("");
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const promptEditorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => recognitionRef.current?.stop(), []);

  useEffect(() => {
    const fillPrompt = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string; inputId?: string }>).detail;
      if (detail?.inputId && detail.inputId !== inputId) return;
      const nextPrompt = detail?.prompt?.trim();
      if (!nextPrompt) return;

      setPrompt(nextPrompt);
      window.requestAnimationFrame(() => (promptEditorRef.current ?? promptInputRef.current)?.focus());
    };

    document.addEventListener("mohasib:fill-dashboard-assistant", fillPrompt);
    return () => document.removeEventListener("mohasib:fill-dashboard-assistant", fillPrompt);
  }, [inputId]);

  function submit(value: string) {
    if (disabled) return;
    const cleanPrompt = value.trim() || (attachments.length ? "Analyse ces documents et présente-moi les points importants." : "");
    if (!cleanPrompt) return;
    if (onSubmit) onSubmit(cleanPrompt, attachments, mentions);
    else {
      document.dispatchEvent(new CustomEvent("mohasib:open-chat", {
        detail: { prompt: cleanPrompt, attachments, mentions, trigger: promptEditorRef.current ?? promptInputRef.current },
      }));
    }
    setPrompt("");
    setMentions([]);
    setAttachments([]);
    setAttachmentError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function addFiles(files: FileList | null) {
    if (!files?.length) return;
    const incoming = Array.from(files);
    const next = [...attachments, ...incoming].slice(0, MAX_FILES);
    const tooLarge = incoming.some((file) => file.size > MAX_FILE_BYTES);
    const totalTooLarge = next.reduce((total, file) => total + file.size, 0) > MAX_TOTAL_BYTES;

    if (tooLarge || totalTooLarge) {
      setAttachmentError("Chaque fichier doit faire moins de 10 Mo, avec 20 Mo maximum au total.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setAttachments(next);
    setAttachmentError(
      attachments.length + incoming.length > MAX_FILES
        ? "Vous pouvez joindre jusqu’à trois fichiers par message."
        : "",
    );
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function toggleDictation() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }

    const speech = window as SpeechWindow;
    const Recognition = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
    if (!Recognition) {
      setDictationError("La dictée vocale n’est pas prise en charge ici. Utilisez la dictée de votre clavier.");
      return;
    }

    if (!window.isSecureContext) {
      setDictationError("La dictée nécessite une connexion sécurisée (HTTPS).");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setDictationError("L’accès au microphone n’est pas disponible dans ce navigateur.");
      return;
    }

    setDictationError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
    } catch (error) {
      setDictationError(
        error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError")
          ? "Autorisez l’accès au microphone dans les réglages du navigateur, puis réessayez."
          : "Aucun microphone utilisable n’a été détecté.",
      );
      return;
    }

    const recognition = new Recognition();
    recognition.lang = "fr-MA";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognitionBase.current = prompt.trim();
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0].transcript)
        .join(" ")
        .trim();
      setPrompt([recognitionBase.current, transcript].filter(Boolean).join(" "));
    };
    recognition.onerror = (event) => {
      setListening(false);
      setDictationError(
        event.error === "not-allowed"
          ? "Autorisez l’accès au microphone pour utiliser la dictée."
          : "La dictée vocale a été interrompue.",
      );
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;

    try {
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      setDictationError("Impossible de démarrer la dictée vocale.");
    }
  }

  return (
    <section
      className={`${styles.assistantBox} mx-auto w-full border border-astryx-border ${chatPanel ? "[--assistant-box-bg:var(--color-dashboard-chat-background)]" : ""} ${compact || chatPanel ? "mb-0 max-w-none" : "mb-4 max-w-[920px]"}`}
      aria-label="Assistant Mohasib"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit(prompt);
        }}
        className={`${styles.assistantForm} relative bg-white ${compact ? "p-2" : "p-3"}`}
      >
        <label htmlFor={inputId} className="sr-only">Poser une question à Assistant Mohasib</label>
        {guestMode ? (
          <textarea
            id={inputId}
            ref={promptInputRef}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit(prompt);
              }
            }}
            rows={2}
            placeholder={placeholder}
            disabled={disabled}
            className="min-h-12 w-full min-w-0 resize-none bg-transparent py-2.5 text-[13px] leading-5 text-[#1A1A2E] outline-none placeholder:text-[#9A9A9A]"
          />
        ) : <MentionTextarea
          id={inputId}
          inputRef={promptEditorRef}
          value={prompt}
          onChange={setPrompt}
          mentions={mentions}
          onMentionsChange={setMentions}
          dossierId={dossierId}
          mentionPickerRequest={mentionPickerRequest}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit(prompt);
            }
          }}
          rows={compact ? 1 : chatPanel ? 3 : 2}
          placeholder={placeholder}
          disabled={disabled}
          className={`${compact ? "min-h-8 py-1.5" : "min-h-12 py-2.5"} min-w-[160px] flex-1 resize-none bg-transparent text-[13px] leading-5 text-[#1A1A2E] outline-none placeholder:text-[#9A9A9A] disabled:bg-transparent`}
        />}
        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Fichiers joints">
            {attachments.map((file, index) => (
              <span
                key={`${file.name}-${file.lastModified}-${index}`}
                className="flex max-w-[240px] items-center gap-1.5 border border-black/[0.08] bg-[#F7F7F4] px-2 py-1 text-[10.5px] text-[#555B66]"
              >
                <FileText size={12} className="shrink-0 text-gold" aria-hidden="true" />
                <span className="truncate">{file.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                  className="flex h-5 w-5 shrink-0 items-center justify-center text-[#8A909B] hover:text-[#B42318]"
                  aria-label={`Retirer ${file.name}`}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className={`${compact ? "mt-1" : "mt-2"} flex items-center justify-between`}>
          <div data-composer-tools className="flex items-center gap-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_FILES}
              onChange={(event) => addFiles(event.currentTarget.files)}
              className="sr-only"
              aria-label="Sélectionner des fichiers à joindre"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled}
              title="Joindre des fichiers"
              aria-label="Joindre des fichiers"
              className="flex h-8 w-8 items-center justify-center text-[#9A9FA8] transition-colors hover:text-[#6B7280] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
            >
              <Paperclip size={17} strokeWidth={1.7} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void toggleDictation()}
              disabled={disabled}
              title={listening ? "Arrêter la dictée" : "Dicter la question"}
              aria-label={listening ? "Arrêter la dictée" : "Dicter la question"}
              aria-pressed={listening}
              className={`flex h-8 w-8 items-center justify-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                listening ? "text-gold" : "text-[#9A9FA8] hover:text-[#6B7280]"
              }`}
            >
              {listening
                ? <MicOff size={17} strokeWidth={1.7} aria-hidden="true" />
                : <Mic size={17} strokeWidth={1.7} aria-hidden="true" />}
            </button>
            {!guestMode && <button
              type="button"
              onClick={() => setMentionPickerRequest((request) => request + 1)}
              disabled={disabled}
              title="Sélectionner une donnée Mohasib"
              aria-label="Sélectionner une donnée Mohasib"
              className="flex h-8 w-8 items-center justify-center text-[#9A9FA8] transition-colors hover:text-[#6B7280] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
            >
              <AtSign size={18} strokeWidth={1.8} aria-hidden="true" />
            </button>}
          </div>
          <button
            type="submit"
            disabled={disabled || (!prompt.trim() && attachments.length === 0)}
            className={`flex shrink-0 items-center justify-center !opacity-100 transition-colors disabled:cursor-not-allowed ${chatPanel
              ? "border border-astryx-border bg-cream text-gold-dark enabled:hover:bg-astryx-hover"
              : "bg-[var(--assistant-send-bg,#845424)] text-[color:var(--assistant-send-ink,white)] enabled:hover:bg-[var(--assistant-send-hover,#6E461E)]"} ${
              squareSendButton ? "relative top-0.5 size-dashboard-send" : "h-8 w-8 rounded-full [--workspace-button-radius:50%]"
            }`}
            aria-label="Envoyer à Assistant Mohasib"
          >
            {chatPanel ? <ArrowUp size={18} strokeWidth={2} aria-hidden="true" />
              : <CornerDownLeft size={squareSendButton ? 16 : 22} strokeWidth={1.75} aria-hidden="true" />}
          </button>
        </div>
        {(dictationError || listening) && (
          <p
            className={`mt-2 text-[11px] leading-4 ${dictationError ? "text-[#B42318]" : "text-[#8A5E24]"}`}
            role="status"
            aria-live="polite"
          >
            {dictationError || "Dictée en cours… Parlez, puis appuyez de nouveau sur le microphone pour arrêter."}
          </p>
        )}
        {attachmentError && (
          <p className="mt-2 text-[11px] leading-4 text-[#B42318]" role="alert">
            {attachmentError}
          </p>
        )}
      </form>
    </section>
  );
}
