import React from "react";

/**
 * Wraps a button's text, leaving icons alone, so the letters themselves are centered. The app uses
 * the device's monospace font, and many of those leave uneven space above and below the letters,
 * which makes text sit off center, most visibly next to an icon. Browsers without `text-box` just
 * center the line as usual.
 */
function centerText(children: React.ReactNode): React.ReactNode[] {
  // Neighboring pieces of text share one wrapper, so the spaces between them are kept.
  const parts: React.ReactNode[] = [];
  let text = "";
  const endText = () => {
    if (text !== "") {
      parts.push(
        // The outer box keeps the usual line height, so buttons keep their size.
        <span key={`text-${parts.length}`} className="inline-flex h-5 items-center">
          <span className="[text-box:trim-both_cap_alphabetic]">{text}</span>
        </span>
      );
    }
    text = "";
  };
  for (const child of React.Children.toArray(children)) {
    if (typeof child === "string" || typeof child === "number") {
      text += child;
    } else {
      endText();
      parts.push(child);
    }
  }
  endText();
  return parts;
}

type ButtonProps = {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit" | "reset";
  /** For buttons whose text needs more context when read on its own. */
  ariaLabel?: string;
};

export const TextButton: React.FC<ButtonProps> = ({
  children,
  onClick,
  disabled = false,
  className = "",
  type = "button",
  ariaLabel,
}) => {
  return (
    <button
      type={type}
      aria-label={ariaLabel}
      onClick={onClick}
      disabled={disabled}
      className={`
        relative inline-flex items-center justify-center
        text-primary font-medium text-sm px-4 py-2
        rounded-full transition-colors duration-200
        hover:bg-primary/10 focus:outline-none focus-visible:ring-2
        focus-visible:ring-primary/40 disabled:opacity-40
        whitespace-nowrap 
        disabled:cursor-not-allowed ${className}
      `}
    >
      {centerText(children)}
    </button>
  );
};

export const TonalButton: React.FC<ButtonProps> = ({
  children,
  onClick,
  disabled = false,
  className = "",
  type = "button",
}) => {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`
        relative inline-flex items-center justify-center
        text-on-secondary-container font-medium text-sm px-4 py-2
        bg-secondary-container rounded-full transition-colors duration-200
        hover:bg-secondary-container/70 focus:outline-none
        focus-visible:ring-2 focus-visible:ring-on-secondary-container/50
        whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed
        ${className}
      `}
    >
      {centerText(children)}
    </button>
  );
};

/** Material 3 filled button, for the one main action in a section. */
export const FilledButton: React.FC<ButtonProps> = ({
  children,
  onClick,
  disabled = false,
  className = "",
  type = "button",
}) => {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`
        relative inline-flex items-center justify-center
        text-on-primary font-medium text-sm px-6 py-2
        bg-primary rounded-full transition-shadow duration-200
        hover:shadow-md focus:outline-none
        focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2
        whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none
        ${className}
      `}
    >
      {centerText(children)}
    </button>
  );
};

interface FloatingActionButtonProps {
  onClick?: () => void;
  icon?: React.ReactNode;
  label?: string; // optional for extended FAB
}

const FloatingActionButton: React.FC<FloatingActionButtonProps> = ({
  onClick,
  icon,
  label,
}) => {
  const isExtended = Boolean(label);

  return (
    <button
      onClick={onClick}
      className={`fixed bottom-6 right-6 z-50 
        flex items-center justify-center gap-3
        transition-shadow hover:shadow-lg
        rounded-full px-5 py-3
        bg-primary text-on-primary shadow-md
        ${isExtended ? "rounded-full" : "w-14 h-14 p-0"}
      `}
    >
      {icon}
      {isExtended && <span className="text-base font-medium">{label}</span>}
    </button>
  );
};

export default FloatingActionButton;