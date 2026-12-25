import {
  useEffect,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type ReactNode,
} from "react";
import { useI18n } from "@/lib/i18n";
import { useBackToClose } from "./navigation";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmVariant = "danger",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmVariant?: ButtonVariant;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  useBackToClose(open, onCancel);
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-5" role="alertdialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-description">
      <button type="button" aria-label={t("common.closeDialog")} className="sheet-scrim absolute inset-0 cursor-default bg-black/70" onClick={onCancel} />
      <div className="sheet-panel relative w-full max-w-sm rounded-[var(--radius-xl)] border border-border-strong bg-surface p-6 shadow-lg">
        <h2 id="confirm-dialog-title" className="text-lg font-bold text-text-primary">{title}</h2>
        <p id="confirm-dialog-description" className="mt-2 text-sm leading-relaxed text-text-secondary">{description}</p>
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="ghost" size="lg" onClick={onCancel}>{t("common.cancel")}</Button>
          <Button type="button" variant={confirmVariant} size="lg" onClick={onConfirm}>{confirmLabel ?? t("common.delete")}</Button>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// BUTTON
// ==========================================
type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "subtle" | "success";
type ButtonSize = "xs" | "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-[#071019] font-semibold hover:bg-accent-hover active:scale-[0.98] shadow-[0_8px_20px_rgba(111,168,220,0.16)] disabled:opacity-40 disabled:pointer-events-none",
  secondary:
    "bg-surface-raised text-text-primary border border-border hover:bg-surface-overlay hover:border-border-strong active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none",
  subtle:
    "bg-accent-muted text-accent font-semibold hover:bg-accent/25 active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none",
  success:
    "bg-success text-[#07130c] font-semibold hover:brightness-110 active:scale-[0.98] shadow-[0_8px_22px_rgba(118,200,147,0.18)] disabled:opacity-40 disabled:pointer-events-none",
  ghost:
    "bg-transparent text-text-secondary hover:bg-surface-raised hover:text-text-primary active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none",
  danger:
    "bg-danger/10 text-danger border border-danger/20 hover:bg-danger/20 active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none",
};

const buttonSizes: Record<ButtonSize, string> = {
  // Touch sized: even the smallest step stays above the 40px practical minimum.
  xs: "h-10 px-3 text-[13px] font-medium rounded-full gap-1.5",
  sm: "h-11 px-4 text-sm font-medium rounded-full gap-1.5",
  md: "h-12 px-5 text-[15px] font-semibold rounded-full gap-2",
  lg: "h-12 px-6 text-base font-semibold rounded-full gap-2.5",
};

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`inline-flex cursor-pointer items-center justify-center transition-all duration-150 select-none outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${buttonVariants[variant]} ${buttonSizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

// ==========================================
// CARD
// ==========================================
interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ className = "", children, ...props }: CardProps) {
  return (
    <div
      className={`rounded-[var(--radius-xl)] border border-border bg-surface ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-4">
      <div className="flex items-center gap-3 min-w-0">
        {icon && (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-muted text-accent">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
            {title}
          </h2>
          {description && (
            <p className="mt-0.5 text-[13px] leading-snug text-text-tertiary">
              {description}
            </p>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

// ==========================================
// INPUT AND SELECT
// ==========================================
interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  suffix?: ReactNode;
  icon?: ReactNode;
}

export function Input({
  label,
  hint,
  suffix,
  icon,
  className = "",
  id,
  ...props
}: InputProps) {
  const inputId = id ?? props.name;
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="text-sm font-medium text-text-secondary"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {icon && (
          <span className="pointer-events-none absolute left-3 text-text-tertiary">
            {icon}
          </span>
        )}
        <input
          id={inputId}
          className={`h-12 w-full rounded-[var(--radius-md)] border border-border bg-surface-raised px-4 text-base text-text-primary placeholder:text-text-quaternary transition-colors duration-150 hover:border-border-strong focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-40 ${
            icon ? "pl-9" : ""
          } ${suffix ? "pr-12" : ""} ${className}`}
          {...props}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-4 text-sm font-mono text-text-tertiary">
            {suffix}
          </span>
        )}
      </div>
      {hint && <p className="text-[13px] leading-snug text-text-tertiary">{hint}</p>}
    </div>
  );
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  children: ReactNode;
}

export function Select({
  label,
  hint,
  className = "",
  id,
  children,
  ...props
}: SelectProps) {
  const selectId = id ?? props.name;
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={selectId}
          className="text-sm font-medium text-text-secondary"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <select
          id={selectId}
          className={`h-12 w-full cursor-pointer appearance-none rounded-[var(--radius-md)] border border-border bg-surface-raised pl-4 pr-10 text-base text-text-primary transition-colors duration-150 hover:border-border-strong focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-40 ${className}`}
          {...props}
        >
          {children}
        </select>
        <div className="pointer-events-none absolute right-3 flex items-center text-text-tertiary">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>
      {hint && <p className="text-[13px] leading-snug text-text-tertiary">{hint}</p>}
    </div>
  );
}

// ==========================================
// AUTHORED ICONS
// ==========================================
export function PlusIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
    </svg>
  );
}

export function TrashIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
    </svg>
  );
}

export function UserIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
    </svg>
  );
}

export function CameraIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
      <circle cx="12" cy="12.5" r="3.75" stroke="currentColor" strokeWidth={1.7} />
      <circle cx="12" cy="12.5" r="1.7" stroke="currentColor" strokeWidth={1.4} opacity={0.95} />
      <circle cx="13.1" cy="11.4" r="0.65" fill="currentColor" stroke="none" opacity={0.28} />
      <path strokeLinecap="round" strokeLinejoin="round" d="M18.75 10.5h.008v.008h-.008V10.5z" />
    </svg>
  );
}

export function MicrophoneIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M6.5 11.5a5.5 5.5 0 0011 0M12 17v4M9 21h6" />
    </svg>
  );
}

export function ClipboardIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5.25H6.75A2.25 2.25 0 004.5 7.5v12a2.25 2.25 0 002.25 2.25h10.5a2.25 2.25 0 002.25-2.25v-12a2.25 2.25 0 00-2.25-2.25H15" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 3.75A1.5 1.5 0 0110.5 2.25h3A1.5 1.5 0 0115 3.75v1.5H9v-1.5zM8 12h8M8 16h5" />
    </svg>
  );
}

export function CheckIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}

export function XIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function SparklesIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM16.894 20.567L16.5 21.75l-.394-1.183a2.25 2.25 0 00-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 001.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 001.423 1.423l1.183.394-1.183.394a2.25 2.25 0 00-1.423 1.423z" />
    </svg>
  );
}

export function PencilIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
    </svg>
  );
}

export function GearIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.592c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87a6.002 6.002 0 011.15.645c.278.18.626.24.94.167l1.27-.292a1.125 1.125 0 011.32.855l.475 1.85a1.125 1.125 0 01-.76 1.33l-1.18.48a1.125 1.125 0 00-.68 1.02v.77c0 .44.26.84.66 1.02l1.18.47a1.125 1.125 0 01.76 1.33l-.474 1.85a1.125 1.125 0 01-1.32.855l-1.27-.29a1.125 1.125 0 00-.94.17 6.002 6.002 0 01-1.15.645 1.125 1.125 0 00-.645.87l-.213 1.28a1.125 1.125 0 01-1.11.94h-2.592a1.125 1.125 0 01-1.11-.94l-.213-1.28a1.125 1.125 0 00-.645-.87 6.002 6.002 0 01-1.15-.645 1.125 1.125 0 00-.94-.167l-1.27.29a1.125 1.125 0 01-1.32-.855l-.474-1.85a1.125 1.125 0 01.76-1.33l1.18-.47a1.125 1.125 0 00.68-1.02v-.77a1.125 1.125 0 00-.66-1.02l-1.18-.48a1.125 1.125 0 01-.76-1.33l.474-1.85a1.125 1.125 0 011.32-.855l1.27.29c.32.073.66.01.94-.167a6.002 6.002 0 011.15-.645c.332-.184.582-.496.645-.87l.213-1.28z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  );
}

export function LockIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
    </svg>
  );
}

export function LogoIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
    </svg>
  );
}

export function ArrowRightIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-5-5 5 5-5 5" />
    </svg>
  );
}

export function ArrowLeftIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 12H5m5 5-5-5 5-5" />
    </svg>
  );
}
