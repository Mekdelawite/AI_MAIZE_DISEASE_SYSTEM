
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  MapPin,
  ShieldCheck,
} from 'lucide-react';

import { PublicLayout } from '../components/layout/PublicLayout';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/authService';
import { GeographySelectors, type GeographySelection, type GeographySelectionDetails } from '../components/common/GeographySelectors';
import { translations } from '../i18n/translations';

const OTP_LENGTH = 6;

export const RegisterPage: React.FC = () => {
  const { t, language, notify } = useApp();
  const { establishSession } = useAuth();
  const navigate = useNavigate();

  // Registration form fields
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [registrationGeography, setRegistrationGeography] = useState<GeographySelection>({ region_id: '', zone_id: '', woreda_id: '', kebele_id: '' });
  const [registrationDetails, setRegistrationDetails] = useState<GeographySelectionDetails>({ ...registrationGeography, region: '', zone: '', woreda: '', kebele: '' });
  const [kebeleName, setKebeleName] = useState('');
  const [preferredLanguage, setPreferredLanguage] =
    useState<'en' | 'am'>(language);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [manualLocationEntry, setManualLocationEntry] = useState(false);
  const [smsOptIn, setSmsOptIn] = useState(true);

  const locationText = (key: string) =>
    translations[preferredLanguage][key] || translations.en[key];

  // OTP flow
  const [showVerificationScreen, setShowVerificationScreen] =
    useState(false);
  const [otp, setOtp] = useState('');
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [loading, setLoading] = useState(false);

  // Feedback
  const [errorMessage, setErrorMessage] =
    useState<string | null>(null);
  const [successMessage, setSuccessMessage] =
    useState<string | null>(null);

  // Request guards and verification snapshot
  const otpRequestRef = useRef(false);
  const otpVerifyRef = useRef(false);
  const registrationRef = useRef(false);
  const phoneSnapshotRef = useRef('');
  const otpAttemptRef = useRef(0);

  const handlePhoneChange = (value: string) => {
    if (value.trim() !== phoneNumber.trim()) {
      otpAttemptRef.current += 1;
      phoneSnapshotRef.current = '';

      setOtp('');
      setPhoneVerified(false);
      setShowVerificationScreen(false);
    }

    setPhoneNumber(value);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      setLocationModalOpen(false);
      setManualLocationEntry(true);
      setErrorMessage(locationText('locationUnavailable'));
      notify(locationText('locationUnavailable'), 'warning');
      return;
    }

    setLocationLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setLocationLoading(false);
        setLocationModalOpen(false);
        setManualLocationEntry(false);
        setErrorMessage(null);
        notify(locationText('locationCaptured'), 'info');
      },
      () => {
        setLocationLoading(false);
        setLocationModalOpen(false);
        setManualLocationEntry(true);
        setErrorMessage(locationText('locationDenied'));
        notify(locationText('locationDenied'), 'warning');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const validateForm = (): boolean => {
    if (!fullName.trim()) {
      setErrorMessage('Full name is required.');
      return false;
    }

    if (!phoneNumber.trim()) {
      setErrorMessage('Phone number is required.');
      return false;
    }

    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters.');
      return false;
    }

    if (!registrationDetails.region || !registrationDetails.woreda || !registrationGeography.woreda_id || (registrationGeography.kebele_id === '__manual__' && kebeleName.trim().length < 2) || (!registrationGeography.kebele_id)) {
      setErrorMessage('Select a verified Kebele or choose “My Kebele is not listed” and enter its name.');
      return false;
    }

    if (!latitude.trim() || !longitude.trim()) {
      setErrorMessage(locationText('locationRequired'));
      return false;
    }

    const parsedLat = Number(latitude);
    const parsedLng = Number(longitude);

    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90 ||
        !Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      setErrorMessage(locationText('locationInvalid'));
      return false;
    }

    return true;
  };

  // STEP 1: Request the OTP and show only the verification screen.
  const handleRequestOTP = async () => {
    if (
      otpRequestRef.current ||
      otpVerifyRef.current ||
      registrationRef.current
    ) {
      return;
    }

    const phone = phoneNumber.trim();

    if (!phone) {
      setErrorMessage('Phone number is required.');
      return;
    }

    otpRequestRef.current = true;
    setOtpLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await authService.requestRegistrationOTP(phone);

      phoneSnapshotRef.current = phone;
      setOtp('');
      setPhoneVerified(false);
      setShowVerificationScreen(true);

      setSuccessMessage(
        'Verification code sent. Check your SMS messages.',
      );

      notify(
        'Verification code sent. Check your SMS messages.',
        'success',
      );
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          'Could not send verification code. Please try again.',
      );
    } finally {
      otpRequestRef.current = false;
      setOtpLoading(false);
    }
  };

  // STEP 3: Create the account using the verified phone number.
  // The explicit verifiedPhone argument avoids stale React state.
  const createAccount = async (verifiedPhone: string) => {
    if (registrationRef.current) return;

    if (
      !verifiedPhone ||
      verifiedPhone !== phoneSnapshotRef.current ||
      verifiedPhone !== phoneNumber.trim()
    ) {
      setErrorMessage(
        'Phone verification no longer matches this number. Please request a new code.',
      );
      return;
    }

    registrationRef.current = true;
    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage('Phone verified. Creating your account...');

    try {
      const parsedLat = latitude.trim()
        ? Number(latitude)
        : undefined;

      const parsedLng = longitude.trim()
        ? Number(longitude)
        : undefined;

      const { token, user } = await authService.register({
        full_name: fullName.trim(),
        phone_number: verifiedPhone,
        password,
        region: registrationDetails.region,
        woreda: registrationDetails.woreda,
        woreda_id: registrationDetails.woreda_id,
        kebele: registrationGeography.kebele_id === '__manual__' ? kebeleName.trim() : registrationDetails.kebele,
        kebele_id: registrationGeography.kebele_id !== '__manual__' ? registrationGeography.kebele_id : undefined,
        preferred_language: preferredLanguage,
        latitude: parsedLat,
        longitude: parsedLng,
        sms_opt_in: smsOptIn,
      });

      await establishSession(token, user);

      setPhoneVerified(true);
      setSuccessMessage(
        'Registration successful! Your account has been created. Opening your dashboard...',
      );

      notify(
        'Registration successful! Welcome to MaizeCare.',
        'success',
      );
      navigate('/farmer/dashboard', { replace: true });
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          'Phone verification succeeded, but account creation failed.',
      );
      setSuccessMessage(null);
    } finally {
      registrationRef.current = false;
      setLoading(false);
    }
  };

  // STEP 2: Verify OTP. Account creation starts immediately after
  // the backend confirms verification.
  const handleVerifyOTP = async (code: string) => {
    if (
      otpVerifyRef.current ||
      registrationRef.current ||
      code.length !== OTP_LENGTH
    ) {
      return;
    }

    const verifiedPhone = phoneSnapshotRef.current;

    if (
      !verifiedPhone ||
      verifiedPhone !== phoneNumber.trim()
    ) {
      setErrorMessage(
        'Phone number changed. Please request a new verification code.',
      );
      return;
    }

    otpVerifyRef.current = true;
    const currentAttempt = ++otpAttemptRef.current;

    setOtpLoading(true);
    setErrorMessage(null);
    setSuccessMessage('Verifying your phone number...');

    let verificationSucceeded = false;

    try {
      const result =
        await authService.verifyRegistrationOTP(
          verifiedPhone,
          code,
        );

      if (currentAttempt !== otpAttemptRef.current) {
        return;
      }

      const data =
        result?.data?.data ??
        result?.data ??
        result;

      // Accept only an explicit successful verification response.
      const verified =
        data?.verified === true ||
        data?.phone_verified === true;

      if (!verified) {
        throw new Error(
          data?.message ||
            'The server did not confirm phone verification.',
        );
      }

      verificationSucceeded = true;
      setPhoneVerified(true);
      setSuccessMessage(
        'Phone verified successfully! Creating your account...',
      );

      notify('Phone number verified successfully.', 'success');
    } catch (err: any) {
      if (currentAttempt === otpAttemptRef.current) {
        setErrorMessage(
          err?.message ||
            'Invalid or expired verification code. Please try again.',
        );
        setSuccessMessage(null);
      }
    } finally {
      otpVerifyRef.current = false;
      setOtpLoading(false);
    }

    // IMPORTANT:
    // Do this after the verification request finishes, without relying
    // on the asynchronous phoneVerified state update.
    if (
      verificationSucceeded &&
      currentAttempt === otpAttemptRef.current
    ) {
      await createAccount(verifiedPhone);
    }
  };

  const handleOTPChange = (value: string) => {
    const code = value.replace(/\D/g, '').slice(0, OTP_LENGTH);

    setOtp(code);
    setErrorMessage(null);
    setSuccessMessage(null);

    if (code.length === OTP_LENGTH) {
      void handleVerifyOTP(code);
    }
  };

  // FIRST submission sends the OTP; it does not create an account.
  const handleSubmit = async (
    e: React.FormEvent<HTMLFormElement>,
  ) => {
    e.preventDefault();

    if (loading || otpLoading) return;

    setErrorMessage(null);
    setSuccessMessage(null);

    if (!validateForm()) return;

    await handleRequestOTP();
  };

  const handleBackToRegistration = () => {
    if (otpLoading || loading) return;

    otpAttemptRef.current += 1;
    phoneSnapshotRef.current = '';

    setOtp('');
    setPhoneVerified(false);
    setShowVerificationScreen(false);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  return (
    <PublicLayout>
      <div className="max-w-xl mx-auto px-6 py-12">
        <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#121A16] p-6 sm:p-8">
          <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100 font-display">
            {showVerificationScreen
              ? 'Verify Your Phone'
              : t('registerTitle')}
          </h1>

          <p className="mt-1.5 text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
            {showVerificationScreen
              ? 'One final step to create your farmer account.'
              : t('registerSubtitle')}
          </p>

          {errorMessage && (
            <div
              className="mt-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3.5 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>{errorMessage}</div>
            </div>
          )}

          {successMessage && (
            <div
              className="mt-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200"
              role="status"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div>{successMessage}</div>
            </div>
          )}

          {!showVerificationScreen ? (
            <form
              onSubmit={handleSubmit}
              className="mt-6 space-y-4"
              noValidate
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="reg-fullname"
                    className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    {t('fullNameLabel')} *
                  </label>

                  <input
                    id="reg-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Abebe Kebede"
                    autoComplete="name"
                    disabled={otpLoading || loading}
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-phone"
                    className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    {t('phoneLabel')} *
                  </label>

                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    value={phoneNumber}
                    onChange={(e) =>
                      handlePhoneChange(e.target.value)
                    }
                    placeholder="e.g. 0911 000 000"
                    autoComplete="tel"
                    disabled={otpLoading || loading}
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="reg-password"
                    className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    {t('passwordLabel')} *
                  </label>

                  <div className="relative">
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      autoComplete="new-password"
                      disabled={otpLoading || loading}
                      className="w-full px-3.5 py-2 pr-10 text-sm rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setShowPassword((p) => !p)
                      }
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500 cursor-pointer"
                      aria-label={
                        showPassword
                          ? 'Hide password'
                          : 'Show password'
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-lang"
                    className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    {t('preferredLangLabel')}
                  </label>

                  <select
                    id="reg-lang"
                    value={preferredLanguage}
                    onChange={(e) =>
                      setPreferredLanguage(
                        e.target.value as 'en' | 'am',
                      )
                    }
                    disabled={otpLoading || loading}
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                  >
                    <option value="en">English (en)</option>
                    <option value="am">አማርኛ / Amharic (am)</option>
                  </select>
                </div>
              </div>

              <GeographySelectors
                value={registrationGeography}
                onChange={(selection) => {
                  if (selection.woreda_id !== registrationGeography.woreda_id) setKebeleName('');
                  setRegistrationGeography(selection);
                }}
                required
                includeKebele
                manualKebele
                manualName={kebeleName}
                onManualNameChange={setKebeleName}
                language={preferredLanguage}
                onSelectionDetails={setRegistrationDetails}
                gridColumns
              />

              <div className="pt-2">
                <span className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                  {locationText('farmLocationLabel')}
                </span>
                <input type="hidden" value={latitude} readOnly />
                <input type="hidden" value={longitude} readOnly />
                <button
                  type="button"
                  onClick={() => setLocationModalOpen(true)}
                  disabled={otpLoading || loading || locationLoading}
                  className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold ${
                    latitude && longitude
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
                      : 'border-emerald-800 text-emerald-800 hover:bg-emerald-50 dark:border-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  <MapPin className="h-4 w-4" />
                  {latitude && longitude
                    ? locationText('locationSaved')
                    : locationText('allowLocationAccess')}
                </button>
                {manualLocationEntry && (
                  <div className="mt-3 space-y-3">
                    <p className="text-xs text-stone-600 dark:text-stone-400">
                      {locationText('manualLocationFallback')}
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                        {locationText('manualLatitudeLabel')}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={latitude}
                          onChange={(event) => {
                            setLatitude(event.target.value);
                            setErrorMessage(null);
                          }}
                          disabled={otpLoading || loading}
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                        />
                      </label>
                      <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                        {locationText('manualLongitudeLabel')}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={longitude}
                          onChange={(event) => {
                            setLongitude(event.target.value);
                            setErrorMessage(null);
                          }}
                          disabled={otpLoading || loading}
                          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-1">
                <label className="flex items-start gap-2.5 text-xs text-stone-700 dark:text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smsOptIn}
                    onChange={(e) => setSmsOptIn(e.target.checked)}
                    disabled={otpLoading || loading}
                    className="mt-0.5 rounded border-stone-300 text-emerald-800 focus:ring-emerald-700"
                  />

                  <span>{t('smsOptInLabel')}</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={otpLoading || loading || !latitude || !longitude}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-900 hover:bg-emerald-800 dark:bg-emerald-700 dark:hover:bg-emerald-600 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
              >
                {otpLoading
                  ? 'Sending verification code...'
                  : t('register')}
              </button>
              <p className="text-center text-xs text-stone-600 dark:text-stone-400">
                Already have an account?{' '}
                <Link to="/login" className="font-semibold text-emerald-800 dark:text-emerald-400 hover:underline">
                  Sign in
                </Link>
              </p>
            </form>
          ) : (
            <div className="mt-6 space-y-5">
              <div className="text-center">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950">
                  <ShieldCheck className="h-7 w-7 text-emerald-700 dark:text-emerald-400" />
                </div>

                <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  Verify your phone number
                </h2>

                <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">
                  We sent a verification code to{' '}
                  <strong>{phoneSnapshotRef.current}</strong>.
                  Enter the six-digit code to create your account.
                </p>
              </div>

              <div>
                <label
                  htmlFor="registration-otp"
                  className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-2"
                >
                  SMS verification code
                </label>

                <input
                  id="registration-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={OTP_LENGTH}
                  value={otp}
                  onChange={(e) => handleOTPChange(e.target.value)}
                  placeholder="Enter 6-digit code"
                  autoFocus
                  disabled={otpLoading || loading}
                  className="w-full rounded-lg border border-stone-300 bg-white px-4 py-4 text-center text-2xl font-semibold tracking-[0.5em] dark:border-stone-700 dark:bg-stone-900 disabled:opacity-60"
                />
              </div>

              {(otpLoading || loading) && (
                <div className="flex items-center justify-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
                  <span className="animate-spin rounded-full h-4 w-4 border-2 border-emerald-700 border-t-transparent" />
                  {loading
                    ? 'Creating your farmer account...'
                    : 'Verifying your code...'}
                </div>
              )}

              <button
                type="button"
                onClick={handleRequestOTP}
                disabled={otpLoading || loading}
                className="w-full rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-900 disabled:opacity-50"
              >
                Resend verification code
              </button>

              <button
                type="button"
                onClick={handleBackToRegistration}
                disabled={otpLoading || loading}
                className="w-full text-sm text-stone-600 hover:underline dark:text-stone-400 disabled:opacity-50"
              >
                Back to registration
              </button>
            </div>
          )}

          {locationModalOpen && (
            <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="location-confirm-title">
              <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-[#121A16]">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  <MapPin className="h-5 w-5" />
                </div>
                <h2 id="location-confirm-title" className="mt-4 text-lg font-bold text-stone-900 dark:text-stone-100">
                  {locationText('locationConsentTitle')}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                  {locationText('locationConsentMessage')}
                </p>
                <div className="mt-5 flex gap-3">
                  <button type="button" onClick={() => {
                    setLocationModalOpen(false);
                    setManualLocationEntry(true);
                  }} disabled={locationLoading} className="min-h-11 flex-1 rounded-lg border border-stone-300 text-sm font-semibold text-stone-700 disabled:opacity-50 dark:border-stone-700 dark:text-stone-300">
                    {locationText('cancel')}
                  </button>
                  <button type="button" onClick={handleDetectLocation} disabled={locationLoading} className="min-h-11 flex-1 rounded-lg bg-emerald-800 text-sm font-semibold text-white disabled:opacity-50">
                    {locationLoading ? locationText('locationAllowing') : locationText('locationAllowAccess')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </PublicLayout>
  );
};
