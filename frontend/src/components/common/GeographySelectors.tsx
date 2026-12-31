import React, { useEffect, useState } from 'react';
import { GeographyOption, locationService } from '../../services/locationService';

export type GeographySelection = { region_id: string; zone_id: string; woreda_id: string; kebele_id: string };
export type GeographySelectionDetails = GeographySelection & {
  region: string;
  zone: string;
  woreda: string;
  kebele: string;
};

export function GeographySelectors({ value, onChange, required = true, includeKebele = true, onSelectionDetails, language = 'en', verifiedKebelesOnly = false, manualKebele = false, manualName = '', onManualNameChange, gridColumns = false }: {
  value: GeographySelection;
  onChange: (selection: GeographySelection) => void;
  required?: boolean;
  includeKebele?: boolean;
  onSelectionDetails?: (selection: GeographySelectionDetails) => void;
  language?: 'en' | 'am';
  verifiedKebelesOnly?: boolean;
  manualKebele?: boolean;
  manualName?: string;
  onManualNameChange?: (name: string) => void;
  gridColumns?: boolean;
}) {
  const [regions, setRegions] = useState<GeographyOption[]>([]);
  const [zones, setZones] = useState<GeographyOption[]>([]);
  const [woredas, setWoredas] = useState<GeographyOption[]>([]);
  const [kebeles, setKebeles] = useState<GeographyOption[]>([]);
  const [loadingRegions, setLoadingRegions] = useState(true);
  const [loadingZones, setLoadingZones] = useState(false);
  const [loadingWoredas, setLoadingWoredas] = useState(false);
  const [loadingKebeles, setLoadingKebeles] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  const setLevelError = (level: string, message: string) => setErrors((previous) => ({ ...previous, [level]: message }));

  useEffect(() => {
    let active = true;
    setLoadingRegions(true); setRegions([]); setLevelError('region_id', '');
    locationService.getRegions(language).then((items) => { if (active) setRegions(items); })
      .catch((cause: unknown) => { if (active) setLevelError('region_id', cause instanceof Error ? cause.message : 'Unable to load regions.'); })
      .finally(() => { if (active) setLoadingRegions(false); });
    return () => { active = false; };
  }, [language, attempt]);

  useEffect(() => {
    let active = true;
    setZones([]); setWoredas([]); setLevelError('zone_id', '');
    if (!value.region_id) { setLoadingZones(false); return () => { active = false; }; }
    setLoadingZones(true);
    locationService.getZones(value.region_id, language).then((items) => { if (active) setZones(items); })
      .catch((cause: unknown) => { if (active) setLevelError('zone_id', cause instanceof Error ? cause.message : 'Unable to load zones.'); })
      .finally(() => { if (active) setLoadingZones(false); });
    return () => { active = false; };
  }, [value.region_id, language, attempt]);

  useEffect(() => {
    let active = true;
    setWoredas([]); setLevelError('woreda_id', '');
    if (!value.zone_id) { setLoadingWoredas(false); return () => { active = false; }; }
    setLoadingWoredas(true);
    locationService.getWoredas(value.zone_id, language).then((items) => { if (active) setWoredas(items); })
      .catch((cause: unknown) => { if (active) setLevelError('woreda_id', cause instanceof Error ? cause.message : 'Unable to load woredas.'); })
      .finally(() => { if (active) setLoadingWoredas(false); });
    return () => { active = false; };
  }, [value.zone_id, language, attempt]);

  useEffect(() => {
    let active = true;
    setKebeles([]); setLevelError('kebele_id', '');
    if (!value.woreda_id) { setLoadingKebeles(false); return () => { active = false; }; }
    setLoadingKebeles(true);
    locationService.getKebeles(value.woreda_id, language).then((items) => { if (active) setKebeles(items); })
      .catch((cause: unknown) => { if (active) setLevelError('kebele_id', cause instanceof Error ? cause.message : 'Unable to load Kebeles.'); })
      .finally(() => { if (active) setLoadingKebeles(false); });
    return () => { active = false; };
  }, [value.woreda_id, language, attempt]);

  const input = 'w-full px-3 py-2 text-sm rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900';
  const optionLabel = (items: GeographyOption[], id: string) => items.find((item) => item.id === id)?.value || '';
  useEffect(() => {
    onSelectionDetails?.({
      ...value,
      region: optionLabel(regions, value.region_id),
      zone: optionLabel(zones, value.zone_id),
      woreda: optionLabel(woredas, value.woreda_id),
      kebele: optionLabel(kebeles, value.kebele_id),
    });
  }, [regions, zones, woredas, kebeles, value.region_id, value.zone_id, value.woreda_id, value.kebele_id, onSelectionDetails]);
  const displayLabels = language === 'am'
    ? { region: 'ክልል', zone: 'ዞን', woreda: 'ወረዳ', kebele: 'ቀበሌ' }
    : { region: 'Region', zone: 'Zone', woreda: 'Woreda', kebele: 'Kebele' };
  return <div className={gridColumns ? 'grid grid-cols-1 gap-4 sm:grid-cols-2' : 'space-y-3'}>
    {Object.values(errors).some(Boolean) && <div role="alert" className="text-xs text-red-700 dark:text-red-300">
      <p>Unable to load location options. {Object.values(errors).find(Boolean)}</p>
      <button type="button" className="underline" onClick={() => { locationService.clearCache(); setAttempt((n) => n + 1); }}>Retry</button>
    </div>}
    {([
      ['region_id', displayLabels.region, regions, loadingRegions, language === 'am' ? 'ክልል ይምረጡ' : 'Select region'],
      ['zone_id', displayLabels.zone, zones, loadingZones, language === 'am' ? 'ዞን ይምረጡ' : 'Select zone'],
      ['woreda_id', displayLabels.woreda, woredas, loadingWoredas, language === 'am' ? 'ወረዳ ይምረጡ' : 'Select woreda'],
      ['kebele_id', displayLabels.kebele, kebeles, loadingKebeles, language === 'am' ? 'ቀበሌ ይምረጡ' : 'Select Kebele'],
    ] as const).filter(([key]) => includeKebele || key !== 'kebele_id').map(([key, label, items, loading, placeholder]) => <label key={key} className="block text-xs font-medium text-stone-700 dark:text-stone-300">
      {label} {required && '*'}
      <select required={required} value={value[key]} disabled={loading || !!errors[key] || (key === 'zone_id' ? !value.region_id : key === 'woreda_id' ? !value.zone_id : key === 'kebele_id' ? !value.woreda_id : false)} className={`${input} mt-1`}
        onChange={(event) => {
          if (key === 'region_id') onChange({ region_id: event.target.value, zone_id: '', woreda_id: '', kebele_id: '' });
          else if (key === 'zone_id') onChange({ ...value, zone_id: event.target.value, woreda_id: '', kebele_id: '' });
          else if (key === 'woreda_id') onChange({ ...value, woreda_id: event.target.value, kebele_id: '' });
          else onChange({ ...value, kebele_id: event.target.value });
        }}>
        <option value="">{loading ? `Loading ${label.toLowerCase()}s...` : errors[key] ? `Unable to load ${label.toLowerCase()} options` : items.length ? placeholder : `No ${label.toLowerCase()} options available`}</option>
        {items.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        {key === 'kebele_id' && manualKebele && <option value="__manual__">{language === 'am' ? 'ቀበሌዬ በዝርዝሩ ውስጥ የለም' : 'My Kebele is not listed'}</option>}
      </select>
      {key === 'kebele_id' && manualKebele && value.kebele_id === '__manual__' && <input required minLength={2} maxLength={50} value={manualName} onChange={(event) => onManualNameChange?.(event.target.value)} placeholder={language === 'am' ? 'የቀበሌ ስም ያስገቡ' : 'Enter Kebele name'} className={`${input} mt-2`} />}
      {key === 'kebele_id' && value.woreda_id && !loading && !errors[key] && kebeles.length === 0 && (
        <span className="mt-1 block text-[11px] text-amber-700 dark:text-amber-300" role="status">
          {language === 'am'
            ? 'ለዚህ ወረዳ የቀበሌ መዝገቦች አልተገኙም። እባክዎ አስተዳዳሪን ያነጋግሩ።'
            : 'No Kebele records are available for this Woreda yet. Please contact an administrator.'}
        </span>
      )}
      {!loading && !errors[key] && value[key] && <span className="sr-only">Selected {label.toLowerCase()}: {optionLabel(items, value[key])}</span>}
    </label>)}
  </div>;
}
