import { KeyboardEvent, useId } from "react";

type TextInputProps = {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: React.HTMLInputTypeAttribute;
  className?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
};

export const TextInput: React.FC<TextInputProps> = ({
  label,
  value,
  onChange,
  placeholder = "",
  type = "text",
  className = "",
  onKeyDown = () => {},
}) => {
  const id = useId();
  return (
    <div className="flex flex-col gap-1 flex-1">
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-on-surface-variant">
          {label}
        </label>
      )}
      <input
        id={id}
        type={type}
        value={value}
        onKeyDown={e => onKeyDown(e)}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`px-4 py-2 rounded border border-outline bg-surface text-on-surface focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition duration-200 text-sm ${className}`}
      />
    </div>
  );
};