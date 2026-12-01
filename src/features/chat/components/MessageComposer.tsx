"use client";

import { AtSign, Paperclip, Send, Smile, X } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ToneReview } from "@/features/tone/ToneReview";
import { cn } from "@/lib/utils";

/** 선택된 파일 한 건 — 아직 업로드 전(fileId 없음). 업로드는 전송 버튼을 누른 뒤 상위에서 일괄로 한다. */
export interface ComposerFile {
  /** React key · 삭제 매칭용 로컬 id (음수 랜덤). */
  key: number;
  file: File;
}

interface Props {
  /** placeholder — 채널은 "제품-논의 채널에 메시지 보내기", DM 은 "이주은 님에게 메시지 보내기" 류. */
  placeholder: string;
  /** 비활성 안내 — 읽기 전용 채널이거나 상대가 탈퇴한 DM 등. 메시지는 있지만 입력은 막을 때. */
  disabledReason?: string;
  /**
   * 전송 핸들러 — 상위에서 낙관적 추가 + 파일 업로드 + 메시지 전송을 담당한다.
   * `files` 는 아직 업로드되지 않은 원본 File 배열. 상위가 `stageChatFile` 로 올리고
   * 받은 fileIds 로 `sendMessageAction` 을 호출한다.
   */
  onSend(content: string, files: File[]): void;
  toneTarget?: { kind: "CHAT"; roomId: number; channelId: number };
}

const MAX_LENGTH = 2000;
/** BE-3 가이드 4-5 — 한 메시지 당 최대 5개. */
const MAX_FILES = 5;

/**
 * 메시지 입력창 — 멀티라인 textarea + 전송 / 첨부 / 멘션 / 이모지 아이콘.
 *
 * ⚠️ 전송 규칙 (Figma Make):
 *   - **Enter** → 전송 (단, IME 조합 중이면 무시 — 한글 입력 끝맺음까지 "Enter" 가 두 번 들어옴)
 *   - **Shift+Enter** → 줄바꿈
 *   - 공백만 있는 메시지는 전송 금지, 단 **첨부 파일이 있으면** 본문 공백도 전송 허용
 * ⚠️ 파일 첨부: 선택만 로컬 state 로 들고, 업로드/전송은 상위 (`ChannelPageClient` 등) 가
 *    `stageChatFile` + `sendMessageAction` 으로 묶어 처리. 이 컴포넌트는 "뭐 올릴지" 만 책임.
 * ⚠️ 멘션·이모지 아이콘은 **자리만** — 각각 BE 멘션 API, 이모지 피커 후속 PR 범위.
 */
export function MessageComposer({ placeholder, disabledReason, onSend, toneTarget }: Props) {
  const [value, setValue] = useState("");
  const [files, setFiles] = useState<ComposerFile[]>([]);
  const [isComposing, setIsComposing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const disabled = Boolean(disabledReason);
  const canSend = !disabled && (value.trim().length > 0 || files.length > 0);

  const handleSend = () => {
    if (!canSend) return;
    onSend(value.trim(), files.map((f) => f.file));
    setValue("");
    setFiles([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter") return;
    if (e.shiftKey) return;
    if (isComposing || e.nativeEvent.isComposing) return;
    e.preventDefault();
    handleSend();
  };

  const handlePickFiles = () => {
    if (disabled) return;
    fileInputRef.current?.click();
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length === 0) return;
    setFiles((prev) => {
      const slots = MAX_FILES - prev.length;
      const next = picked.slice(0, Math.max(0, slots)).map((file) => ({
        key: -Date.now() - Math.floor(Math.random() * 1_000_000),
        file,
      }));
      return [...prev, ...next];
    });
    e.target.value = "";
  };

  const removeFile = (key: number) => {
    setFiles((prev) => prev.filter((f) => f.key !== key));
  };

  return (
    <div className="border-border bg-surface mx-auto w-full max-w-[720px] rounded-[var(--radius-card)] border px-3 pb-2 pt-2 shadow-sm">
      <div className="flex items-center justify-between pb-1">
        <div className="text-muted-foreground inline-flex items-center gap-1 text-[11px]">
          <AtSign aria-hidden="true" className="size-3.5" />
          멘션하려면 @ 를 입력하세요
        </div>
      </div>
      <Textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => setValue(e.target.value.slice(0, MAX_LENGTH))}
        onKeyDown={handleKeyDown}
        onCompositionStart={() => setIsComposing(true)}
        onCompositionEnd={() => setIsComposing(false)}
        placeholder={disabledReason ?? placeholder}
        disabled={disabled}
        rows={2}
        aria-label="메시지 입력"
        className={cn(
          "min-h-[2.75rem] max-h-32 resize-none overflow-y-auto border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0",
          disabled && "cursor-not-allowed",
        )}
      />

      {files.length > 0 && (
        <ul
          aria-label="첨부 파일 목록"
          className="mt-1 flex flex-wrap gap-1.5 border-t border-dashed border-border pt-2"
        >
          {files.map(({ key, file }) => (
            <li
              key={key}
              className="group bg-muted text-muted-foreground inline-flex max-w-[220px] items-center gap-1.5 rounded-[var(--radius-control)] py-1 pl-2 pr-1 text-xs"
            >
              <Paperclip aria-hidden="true" className="size-3 shrink-0" />
              <span className="min-w-0 truncate" title={file.name}>
                {file.name}
              </span>
              <span className="shrink-0 text-[10px] opacity-70">
                {formatSize(file.size)}
              </span>
              <button
                type="button"
                onClick={() => removeFile(key)}
                aria-label={`${file.name} 제거`}
                className="text-muted-foreground hover:text-destructive inline-flex size-4 items-center justify-center rounded-sm"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={handleFilesSelected}
        aria-hidden="true"
        tabIndex={-1}
      />

      <div className="mt-1 flex items-center justify-between">
        <div className="text-muted-foreground inline-flex items-center gap-1">
          <IconButton
            label={files.length >= MAX_FILES ? `최대 ${MAX_FILES}개까지 첨부할 수 있어요` : "파일 첨부"}
            onClick={handlePickFiles}
            disabled={disabled || files.length >= MAX_FILES}
          >
            <Paperclip className="size-4" />
          </IconButton>
          <IconButton label="이모지" disabled title="이모지 선택 — 후속 작업">
            <Smile className="size-4" />
          </IconButton>
          {toneTarget && <ToneReview target={toneTarget} value={value} onApply={setValue} maxLength={MAX_LENGTH} disabled={disabled} />}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground hidden text-[11px] sm:inline">
            {disabled
              ? disabledReason
              : files.length > 0
                ? `첨부 ${files.length}/${MAX_FILES} · Enter 로 전송`
                : "Enter 로 전송 · Shift+Enter 로 줄바꿈"}
          </span>
          <Button
            type="button"
            size="sm"
            onClick={handleSend}
            disabled={!canSend}
            aria-label="메시지 전송"
            className="h-8"
          >
            <Send className="size-3.5" />
            보내기
          </Button>
        </div>
      </div>
    </div>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  title,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick?: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      title={title ?? label}
      className="text-muted-foreground hover:bg-muted hover:text-foreground disabled:hover:bg-transparent inline-flex size-7 items-center justify-center rounded-[var(--radius-control)] disabled:cursor-not-allowed disabled:opacity-60"
    >
      {children}
    </button>
  );
}

/** "12.3 KB" / "4.2 MB" 짧은 라벨 — 상세 Explorer 용이 아니라 inline 표시용이라 단위 하나만 쓴다. */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
