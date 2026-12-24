import React from 'react';
import { Check, Circle } from 'lucide-react';

interface AdminPasswordStrengthMeterProps {
  password: string;
}

export function getAdminPasswordStrength(password: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barColor: string;
  textColor: string;
  checks: { length: boolean; upper: boolean; number: boolean; symbol: boolean };
} {
  const checks = {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
  };

  if (!password) {
    return {
      score: 0,
      label: '',
      barColor: 'bg-slate-200',
      textColor: 'text-slate-400',
      checks,
    };
  }

  let pts = 0;
  if (password.length >= 6) pts += 1;
  if (checks.length) pts += 1;
  if (checks.upper && /[a-z]/.test(password)) pts += 1;
  if (checks.number) pts += 1;
  if (checks.symbol) pts += 1;

  if (pts <= 1) {
    return { score: 1, label: 'Weak', barColor: 'bg-rose-500', textColor: 'text-rose-600', checks };
  }
  if (pts === 2) {
    return { score: 2, label: 'Fair', barColor: 'bg-amber-500', textColor: 'text-amber-600', checks };
  }
  if (pts === 3 || pts === 4) {
    return { score: 3, label: 'Good', barColor: 'bg-sky-500', textColor: 'text-sky-700', checks };
  }
  return { score: 4, label: 'Strong', barColor: 'bg-emerald-500', textColor: 'text-emerald-700', checks };
}

export const AdminPasswordStrengthMeter: React.FC<AdminPasswordStrengthMeterProps> = ({ password }) => {
  if (!password) return null;
  const { score, label, barColor, textColor, checks } = getAdminPasswordStrength(password);

  return (
    <div className="mt-2 space-y-1.5 rounded-lg border border-slate-200/90 bg-slate-50/80 p-2.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-slate-600">Password strength</span>
        <span className={`font-bold ${textColor}`}>{label}</span>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className={`h-1.5 rounded-full transition-colors ${idx <= score ? barColor : 'bg-slate-200'}`}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5 text-[10px] font-medium">
        {[
          { ok: checks.length, text: '8+ chars' },
          { ok: checks.upper, text: 'Uppercase' },
          { ok: checks.number, text: 'Number' },
          { ok: checks.symbol, text: 'Symbol' },
        ].map((item) => (
          <span
            key={item.text}
            className={`inline-flex items-center gap-1 ${item.ok ? 'text-emerald-700' : 'text-slate-400'}`}
          >
            {item.ok ? <Check className="h-3 w-3 stroke-[3]" /> : <Circle className="h-2.5 w-2.5" />}
            {item.text}
          </span>
        ))}
      </div>
    </div>
  );
};
