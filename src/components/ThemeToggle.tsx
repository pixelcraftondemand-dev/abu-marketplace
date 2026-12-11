import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { ThemeMode } from '../lib/theme';

interface ThemeToggleProps {
  theme: ThemeMode;
  onToggle: () => void;
  className?: string;
  showLabel?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  theme,
  onToggle,
  className = '',
  showLabel = false,
}) => {
  const isDark = theme === 'dark';

  const Icon = isDark ? Sun : Moon;
  const label = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';

  return (
    <button
      type="button"
      onClick={onToggle}
      title={label}
      aria-label={label}
      className={`flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-full text-sm text-[#d0e4ff] transition-colors hover:bg-white/10 hover:text-white cursor-pointer ${className}`}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
      {showLabel && <span>{isDark ? 'Light mode' : 'Dark mode'}</span>}
    </button>
  );
};
