import React from 'react';
import {
  Calendar,
  CloudRain,
  Droplets,
  Info,
  Megaphone,
  ShieldAlert,
  Sprout,
  Stethoscope,
} from 'lucide-react';
import { FarmerNotification } from '../../services/notificationService';

export function notificationVisual(type?: string) {
  const category = type || '';
  if (['outbreak_alert', 'disease_outbreak_alert', 'possible_outbreak_alert', 'regional_alert'].includes(category)) {
    return { Icon: ShieldAlert, tone: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' };
  }
  if (category === 'weather_alert') {
    return { Icon: CloudRain, tone: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300' };
  }
  if (category === 'soil_water_alert') {
    return { Icon: Droplets, tone: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300' };
  }
  if (['crop_activity', 'crop_guidance', 'crop_cultivation_guidance'].includes(category)) {
    return { Icon: Sprout, tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' };
  }
  if (['diagnosis_advisory', 'disease_diagnosis_advisory'].includes(category)) {
    return { Icon: Stethoscope, tone: 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300' };
  }
  if (['announcement', 'admin_announcement'].includes(category)) {
    return { Icon: Megaphone, tone: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' };
  }
  if (category === 'agricultural_advisory') {
    return { Icon: Sprout, tone: 'bg-lime-100 text-lime-800 dark:bg-lime-950/60 dark:text-lime-300' };
  }
  return { Icon: Info, tone: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300' };
}

interface NotificationCenterItemProps {
  item: FarmerNotification;
  categoryLabel: string;
  readLabel: string;
  unreadLabel: string;
  openLabel: string;
  formattedDate: string;
  onClick: () => void;
}

export const NotificationCenterItem: React.FC<NotificationCenterItemProps> = ({
  item,
  categoryLabel,
  readLabel,
  unreadLabel,
  openLabel,
  formattedDate,
  onClick,
}) => {
  const { Icon, tone } = notificationVisual(item.notification_type);

  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-label={`${item.title}. ${categoryLabel}. ${item.is_read ? readLabel : unreadLabel}`}
        className={`group relative w-full rounded-xl border p-3.5 text-left shadow-sm transition-all hover:-translate-y-px hover:shadow-md focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 dark:focus-visible:ring-emerald-400 sm:p-4 ${item.is_read ? 'border-stone-200 bg-white hover:border-emerald-200 dark:border-stone-800 dark:bg-[#101814] dark:hover:border-emerald-900' : 'border-emerald-200 bg-emerald-50/70 hover:border-emerald-300 dark:border-emerald-900/80 dark:bg-emerald-950/20 dark:hover:border-emerald-800'}`}
      >
        <div className="flex items-start gap-3">
          <span className={`relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
            <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
            {!item.is_read && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-600 ring-2 ring-emerald-50 dark:bg-emerald-400 dark:ring-[#101814]" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="line-clamp-2 text-sm font-semibold leading-snug text-stone-900 dark:text-stone-100">{item.title}</div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.is_read ? 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300' : 'bg-emerald-700 text-white'}`}>{item.is_read ? readLabel : unreadLabel}</span>
            </div>
            <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">{categoryLabel}</div>
            <p className="mt-2 line-clamp-2 whitespace-pre-line break-words text-sm leading-relaxed text-stone-700 dark:text-stone-300">{item.message}</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-stone-500 dark:text-stone-400">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                {formattedDate}
              </span>
              <span className="font-semibold text-emerald-800 transition-colors group-hover:text-emerald-950 group-focus-visible:text-emerald-950 dark:text-emerald-300 dark:group-hover:text-emerald-200">
                {openLabel} <span aria-hidden="true">→</span>
              </span>
            </div>
          </div>
        </div>
      </button>
    </li>
  );
};
