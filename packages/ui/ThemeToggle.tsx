import { Moon, Sun } from 'lucide-react';
import { useText } from './language';

export function ThemeToggle({ theme, select }: { theme: string; select: (name: 'dark' | 'light-dull') => void }) {
  const t = useText();
  const light = theme === 'light-dull' || theme === 'light';
  const label = light ? t('切换到曜石黑', 'Switch to Obsidian') : t('切换到纸白', 'Switch to Paper');
  const Icon = light ? Moon : Sun;
  return <button type="button" className="icon-btn theme-toggle" title={label} aria-label={label}
    onClick={() => select(light ? 'dark' : 'light-dull')}><Icon size={19} aria-hidden="true"/></button>;
}
