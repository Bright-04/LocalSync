import { useState } from 'react';
import { quietButton } from './styles.ts';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access was refused; the QR code still works.
    }
  };
  return (
    <button type="button" className={quietButton} onClick={() => void copy()}>
      {copied ? 'Copied' : label}
    </button>
  );
}
