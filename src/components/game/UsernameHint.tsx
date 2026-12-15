const HINT_COLORS = {
  neutral: 'text-slate-500',
  error: 'text-rose-300',
  success: 'text-emerald-300',
};

interface UsernameHintProps {
  tone: keyof typeof HINT_COLORS;
  text: string;
}

export default function UsernameHint({ tone, text }: UsernameHintProps) {
  return <p className={`mt-2 text-xs ${HINT_COLORS[tone]}`}>{text}</p>;
}
