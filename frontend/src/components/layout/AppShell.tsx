import React, { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertOctagon,
  ArrowLeft,
  BarChart3,
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  CloudSun,
  Droplets,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Megaphone,
  MessageSquare,
  Moon,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Sun,
  Sprout,
  Stethoscope,
  Info,
  User,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { FarmerNotification, notificationService } from '../../services/notificationService';
import { offlineDiagnosisStore } from '../../services/offlineDiagnosisStore';
import { MaizeLogo } from '../common/MaizeLogo';

interface NavItem {
  to: string;
  labelKey: string;
  icon: React.FC<{ className?: string }>;
}

export const AppShell: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, subtitle, actions, children }) => {
  const {
    t,
    language,
    setLanguage,
    theme,
    toggleTheme,
    isOnline,
    connectionStatus,
    offlineSyncStatus,
  } = useApp();
  const { user, effectiveRole, routePreviewRole, setRoutePreviewRole, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileProfileOpen, setMobileProfileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('maizecare.sidebarCollapsed') === 'true',
  );
  const [notificationCount, setNotificationCount] = useState(0);
  const [notificationPanelOpen, setNotificationPanelOpen] = useState(false);
  const [notifications, setNotifications] = useState<FarmerNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationError, setNotificationError] = useState(false);
  const [notificationActionError, setNotificationActionError] = useState(false);
  const [selectedNotificationId, setSelectedNotificationId] = useState<number | null>(null);
  const [queuedCount, setQueuedCount] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();
  const connectionLabel = t({
    checking: 'connectionCheckingStatus',
    online: 'onlineStatus',
    offline: 'offlineStatus',
    unavailable: 'connectionUnavailableStatus',
  }[connectionStatus]);
  const syncStatusLabel = t({
    idle: '',
    syncing: 'syncInProgressStatus',
    succeeded: 'syncCompleted',
    failed: 'syncFailedWillRetry',
  }[offlineSyncStatus]);
  const connectionTone = isOnline
    ? 'text-emerald-700 dark:text-emerald-300'
    : connectionStatus === 'checking'
      ? 'text-stone-600 dark:text-stone-300'
      : 'text-amber-800 dark:text-amber-300';

  React.useEffect(() => {
    if (
      effectiveRole !== 'farmer' ||
      user?.role !== 'farmer' ||
      user.id === undefined ||
      user.id === null
    ) {
      setQueuedCount(0);
      return;
    }

    let active = true;
    const refreshQueuedCount = async () => {
      try {
        const pending = await offlineDiagnosisStore.getPending(user.id);
        if (active) setQueuedCount(pending.length);
      } catch (error) {
        console.error('Could not load the farmer offline diagnosis count:', error);
      }
    };

    void refreshQueuedCount();
    window.addEventListener(
      'maizecare:offline-diagnosis-queue-changed',
      refreshQueuedCount,
    );
    window.addEventListener(
      'maizecare:offline-diagnosis-sync-status',
      refreshQueuedCount,
    );
    return () => {
      active = false;
      window.removeEventListener(
        'maizecare:offline-diagnosis-queue-changed',
        refreshQueuedCount,
      );
      window.removeEventListener(
        'maizecare:offline-diagnosis-sync-status',
        refreshQueuedCount,
      );
    };
  }, [effectiveRole, user?.id, user?.role]);

  const refreshNotificationCount = React.useCallback(async () => {
    if (!effectiveRole) {
      setNotificationCount(0);
      return;
    }
    if (document.visibilityState !== 'visible') return;
    if (!isOnline) {
      setNotificationCount(0);
      return;
    }
    try {
      setNotificationCount(await notificationService.getUnreadCount());
    } catch {
      setNotificationError(true);
    }
  }, [effectiveRole, isOnline]);

  const loadNotifications = React.useCallback(async () => {
    if (!effectiveRole) return;
    if (!isOnline) {
      setNotifications([]);
      setNotificationCount(0);
      setNotificationError(true);
      return;
    }
    setNotificationsLoading(true);
    setNotificationError(false);
    try {
      const [items, count] = await Promise.all([
        notificationService.getFarmerNotifications(),
        notificationService.getUnreadCount(),
      ]);
      setNotifications(items);
      setNotificationCount(count);
    } catch {
      // Keep the last successful data visible while offering an explicit retry.
      setNotificationError(true);
    } finally {
      setNotificationsLoading(false);
    }
  }, [effectiveRole, isOnline]);

  React.useEffect(() => {
    if (!effectiveRole) {
      setNotificationCount(0);
      setNotifications([]);
      setNotificationPanelOpen(false);
      return;
    }
    if (!isOnline) {
      setNotificationCount(0);
      if (connectionStatus !== 'checking') {
        setNotifications([]);
        setNotificationPanelOpen(false);
        setNotificationError(true);
      }
      return;
    }
    void refreshNotificationCount();
    const timer = window.setInterval(() => void refreshNotificationCount(), 20_000);
    const onFocus = () => void refreshNotificationCount();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshNotificationCount();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [effectiveRole, isOnline, connectionStatus, refreshNotificationCount]);

  const toggleNotificationPanel = () => {
    const opening = !notificationPanelOpen;
    setNotificationPanelOpen(opening);
    setNotificationActionError(false);
    if (opening) {
      setSelectedNotificationId(null);
      void loadNotifications();
    }
  };

  const handleNotificationClick = async (item: FarmerNotification) => {
    setSelectedNotificationId(item.id);
    setNotificationActionError(false);
    try {
      if (!item.is_read) await notificationService.markNotificationRead(item.id);
      setNotifications((current) => current.map((row) => row.id === item.id ? { ...row, is_read: true } : row));
      await refreshNotificationCount();
      if (item.conversation_id) {
        setNotificationPanelOpen(false);
        navigate(`/messages?conversation_id=${encodeURIComponent(String(item.conversation_id))}`);
      }
    } catch {
      setNotificationActionError(true);
    }
  };

  const handleMarkAllRead = async () => {
    setNotificationActionError(false);
    try {
      await notificationService.markAllNotificationsRead();
      setNotifications((current) => current.map((item) => ({ ...item, is_read: true })));
      setNotificationCount(0);
    } catch {
      setNotificationActionError(true);
    }
  };

  const notificationCategory = (type?: string) => {
    const keys: Record<string, string> = {
      outbreak_alert: 'notificationCategoryOutbreak', disease_outbreak_alert: 'notificationCategoryOutbreak',
      regional_alert: 'notificationCategoryRegional', weather_alert: 'notificationCategoryWeather',
      crop_activity: 'notificationCategoryCrop', soil_water_alert: 'notificationCategorySoilWater',
      agricultural_advisory: 'notificationCategoryAgricultural',
      crop_guidance: 'notificationCategoryCrop', crop_cultivation_guidance: 'notificationCategoryCrop',
      diagnosis_advisory: 'notificationCategoryDiagnosis', disease_diagnosis_advisory: 'notificationCategoryDiagnosis',
      announcement: 'notificationCategoryAnnouncement', admin_announcement: 'notificationCategoryAnnouncement',
      system: 'notificationCategorySystem', system_notification: 'notificationCategorySystem',
    };
    return t(keys[type || ''] || 'notificationCategoryGeneral');
  };

  const notificationVisual = (type?: string) => {
    const category = type || '';
    if (['outbreak_alert', 'disease_outbreak_alert', 'regional_alert'].includes(category)) {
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
    if (['agricultural_advisory'].includes(category)) {
      return { Icon: Sprout, tone: 'bg-lime-100 text-lime-800 dark:bg-lime-950/60 dark:text-lime-300' };
    }
    return { Icon: Info, tone: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300' };
  };

  const notificationDate = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString(language === 'am' ? 'am-ET' : 'en-ET', { dateStyle: 'medium', timeStyle: 'short' });
  };

  const selectedNotification = notifications.find((item) => item.id === selectedNotificationId) ?? null;

  React.useEffect(() => {
    setMobileMenuOpen(false);
    setMobileProfileOpen(false);
    setNotificationPanelOpen(false);
  }, [location.pathname]);

  const toggleSidebar = () => {
    setSidebarCollapsed((collapsed) => {
      const next = !collapsed;
      localStorage.setItem('maizecare.sidebarCollapsed', String(next));
      return next;
    });
  };

  const farmerNav: NavItem[] = [
    { to: '/farmer/dashboard', labelKey: 'navDashboard', icon: LayoutDashboard },
    { to: '/farmer/diagnose', labelKey: 'navDiagnose', icon: ScanLine },
    { to: '/farmer/history', labelKey: 'navHistory', icon: History },
    { to: '/farmer/weather', labelKey: 'navWeather', icon: CloudSun },
    { to: '/farmer/calendar', labelKey: 'navCalendar', icon: Calendar },
    { to: '/farmer/discussion', labelKey: 'navDiscussion', icon: MessageSquare },
    { to: '/messages', labelKey: 'navMessages', icon: MessageSquare },
    { to: '/farmer/profile', labelKey: 'navProfile', icon: User },
  ];

  const extensionNav: NavItem[] = [
    { to: '/extension/dashboard', labelKey: 'navExtDashboard', icon: LayoutDashboard },
    { to: '/extension/cases', labelKey: 'navExtCases', icon: ScanLine },
    { to: '/extension/map', labelKey: 'navExtMap', icon: MapPin },
    { to: '/farmer/discussion', labelKey: 'navDiscussion', icon: MessageSquare },
    { to: '/messages', labelKey: 'navMessages', icon: MessageSquare },
    { to: '/admin/outbreaks', labelKey: 'navAdminOutbreaks', icon: AlertOctagon },
    { to: '/admin/reports', labelKey: 'navAdminReports', icon: FileSpreadsheet },
  ];

  const adminNav: NavItem[] = [
    { to: '/admin/dashboard', labelKey: 'navAdminDashboard', icon: BarChart3 },
    { to: '/admin/users', labelKey: 'navAdminUsers', icon: Users },
    { to: '/admin/farmers', labelKey: 'navAdminFarmers', icon: User },
    { to: '/admin/extension-agents', labelKey: 'navAdminAgents', icon: ShieldAlert },
    { to: '/admin/geo-diseases', labelKey: 'navAdminGeoMap', icon: MapPin },
    { to: '/admin/outbreaks', labelKey: 'navAdminOutbreaks', icon: AlertOctagon },
    { to: '/admin/reports', labelKey: 'navAdminReports', icon: FileSpreadsheet },
    { to: '/farmer/discussion', labelKey: 'navDiscussion', icon: MessageSquare },
  ];

  const activeNav =
    effectiveRole === 'admin'
      ? adminNav
      : effectiveRole === 'extension_agent'
      ? extensionNav
      : farmerNav;
  const mobileFarmerNav = [
    { to: '/farmer/dashboard', labelKey: 'mobileNavHome', icon: LayoutDashboard, active: location.pathname === '/farmer/dashboard' },
    { to: '/farmer/weather', labelKey: 'navWeather', icon: CloudSun, active: location.pathname === '/farmer/weather', important: true },
    { to: '/farmer/diagnose', labelKey: 'mobileNavDiagnose', icon: ScanLine, active: location.pathname.startsWith('/farmer/diagnose'), primary: true },
    { to: '/farmer/history', labelKey: 'navHistory', icon: History, active: location.pathname.startsWith('/farmer/history') },
    { to: '/farmer/calendar', labelKey: 'mobileNavCalendar', icon: Calendar, active: location.pathname === '/farmer/calendar' },
  ];

  const roleLabel = language === 'am'
    ? effectiveRole === 'admin'
      ? 'አስተዳዳሪ'
      : effectiveRole === 'extension_agent'
      ? 'የግብርና ኤክስቴንሽን ባለሙያ'
      : 'አርሶ አደር'
    : effectiveRole === 'admin'
      ? 'Administrator'
      : effectiveRole === 'extension_agent'
      ? 'Extension Agent'
      : 'Smallholder Farmer';

  const localizedTitles: Record<string, string> = {
    'Diagnosis Result': 'የምርመራ ውጤት',
    'Maize Leaf Diagnosis Result': 'የበቆሎ ቅጠል ምርመራ ውጤት',
    'Geo-Disease Map': 'የበሽታ ጂኦ ካርታ',
    'SMS Notification Dispatch': 'የSMS ማሳወቂያ መላኪያ',
    'Send Regional Alert': 'የክልል ማንቂያ ላክ',
  };
  const localizedSubtitles: Record<string, string> = {
    'Review AI classification, Grad-CAM explainability, and advisory.': 'የAI ምደባን፣ የGrad-CAM ማብራሪያን እና የግብርና ምክርን ይመልከቱ።',
    'MobileNetV2 classification output, Grad-CAM visual attention heatmap, and server-generated agronomic advisory.': 'የMobileNetV2 ምደባ ውጤትን፣ የGrad-CAM ምስላዊ ማብራሪያን እና ከሰርቨር የተዘጋጀ የግብርና ምክርን ይመልከቱ።',
    'Detailed view of historical maize leaf classification, Grad-CAM explainability, and saved advisory.': 'የቀድሞ የበቆሎ ቅጠል ምርመራን፣ የGrad-CAM ማብራሪያን እና የተቀመጠ ምክርን በዝርዝር ይመልከቱ።',
    'Manage your personal information, regional woreda assignment, GPS coordinates for local weather, and SMS alert preferences.': 'የግል መረጃዎን፣ ክልልና ወረዳዎን፣ ለአካባቢያዊ የአየር ሁኔታ የGPS መጋጠሚያዎችን እና የSMS ማንቂያ ምርጫዎችን ያስተዳድሩ።',
  };
  const pageTitle = language === 'am'
    ? localizedTitles[title] || title.replace(/^Diagnosis Record/, 'የምርመራ መዝገብ')
    : title;
  const pageSubtitle = language === 'am' && subtitle ? localizedSubtitles[subtitle] || subtitle : subtitle;

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className={`min-h-screen flex ${effectiveRole === 'farmer' ? 'bg-[#F4F7F5]' : 'bg-[#F7F8F4]'} dark:bg-[#0C1310] text-[#17231C] dark:text-stone-100`}>
      {/* Desktop Sidebar (260px) */}
      <aside className={`hidden lg:flex lg:flex-col fixed inset-y-0 left-0 z-30 border-r border-stone-200 dark:border-stone-800 transition-[width] duration-200 ${effectiveRole === 'farmer' ? 'border-emerald-950 bg-[#0F4C3A] text-white' : 'bg-white dark:bg-[#101814]'} ${sidebarCollapsed ? 'w-[72px]' : effectiveRole === 'farmer' ? 'w-[224px]' : 'w-[264px]'}`}>
        <div className={`h-[70px] border-b border-stone-200 dark:border-stone-800 flex items-center ${sidebarCollapsed ? 'justify-center' : 'px-6 gap-3'}`}>
          <MaizeLogo className="w-7 h-7 shrink-0" />
          {!sidebarCollapsed && (
            <Link
              to="/"
                className={`min-w-0 flex-1 text-base font-bold tracking-tight font-display whitespace-nowrap ${effectiveRole === 'farmer' ? 'text-white' : 'text-emerald-950 dark:text-emerald-200'}`}
            >
              {t('brandName')}
            </Link>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            className={`absolute top-4 p-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 shadow-sm hover:bg-stone-100 dark:hover:bg-stone-800 ${sidebarCollapsed ? 'left-[56px]' : effectiveRole === 'farmer' ? 'left-[208px]' : 'left-[248px]'}`}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <div className={`border-b border-stone-200/70 dark:border-stone-800/70 text-xs text-stone-600 dark:text-stone-400 ${sidebarCollapsed ? 'px-2 py-3.5' : 'px-6 py-3.5'}`}>
          {sidebarCollapsed ? (
            <div className="flex justify-center">
              <User className="w-5 h-5" />
            </div>
          ) : (
            <>
          <div className={`font-medium truncate ${effectiveRole === 'farmer' ? 'text-white' : 'text-stone-900 dark:text-stone-100'}`}>
            {user?.full_name || user?.name || user?.phone_number || (language === 'am' ? 'የተረጋገጠ የስራ ቦታ' : 'Authenticated Workspace')}
          </div>
          <div className={`mt-0.5 flex items-center gap-1.5 ${effectiveRole === 'farmer' ? 'text-emerald-50' : 'text-stone-500 dark:text-stone-400'}`}>
            <span>{roleLabel}</span>
            {user?.region && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{user.region}</span>
              </>
            )}
          </div>
            </>
          )}
        </div>

        <nav className={`flex-1 px-3 py-4 space-y-1 overflow-visible ${sidebarCollapsed ? 'overflow-x-hidden' : ''}`} aria-label="Workspace navigation">
          {activeNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${sidebarCollapsed ? 'justify-center px-2' : 'px-3'} ${
                    isActive
                      ? effectiveRole === 'farmer'
                        ? 'bg-white text-[#0F4C3A] shadow-sm'
                        : 'bg-emerald-900 text-white dark:bg-emerald-800 dark:text-white'
                      : effectiveRole === 'farmer'
                        ? 'text-emerald-50 hover:bg-white/10'
                        : 'text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800/70'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{effectiveRole === 'farmer' ? ({
                  navDashboard: 'ዳሽቦርድ',
                  navDiagnose: 'መርምር',
                  navHistory: 'ታሪክ',
                  navWeather: 'የአየር ሁኔታ',
                  navCalendar: 'የጊዜ ሰሌዳ',
                  navDiscussion: 'ውይይት',
                } as Record<string,string>)[item.labelKey] || t(item.labelKey) : t(item.labelKey)}</span>}
              </NavLink>
            );
          })}
        </nav>

        {/* Sidebar Footer Controls */}
        <div className={`border-t border-stone-200 dark:border-stone-800 space-y-3 ${sidebarCollapsed ? 'p-2' : 'p-4'}`}>
          {/* Language & Theme Switcher */}
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? t('darkTheme') : t('lightTheme')}
              className={`mx-auto p-2 rounded-lg border cursor-pointer flex ${effectiveRole === 'farmer' ? 'border-white/30 text-white hover:bg-white/10' : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'}`}
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          ) : (
          <div className="flex items-center justify-between gap-2">
            <div className={`flex items-center gap-1 p-1 rounded-lg flex-1 ${effectiveRole === 'farmer' ? 'bg-white/10' : 'bg-stone-100 dark:bg-stone-800'}`}>
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`flex-1 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  language === 'en'
                    ? effectiveRole === 'farmer' ? 'bg-white text-[#0F4C3A] shadow-xs' : 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                    : effectiveRole === 'farmer' ? 'text-emerald-50' : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLanguage('am')}
                className={`flex-1 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  language === 'am'
                    ? effectiveRole === 'farmer' ? 'bg-white text-[#0F4C3A] shadow-xs' : 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                    : effectiveRole === 'farmer' ? 'text-emerald-50' : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                አማርኛ
              </button>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? t('darkTheme') : t('lightTheme')}
              className={`p-2 rounded-lg border cursor-pointer ${effectiveRole === 'farmer' ? 'border-white/30 text-white hover:bg-white/10' : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'}`}
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
          )}

          {!sidebarCollapsed && <div className={`flex flex-wrap items-center justify-between gap-1 text-xs px-1 ${effectiveRole === 'farmer' ? 'text-emerald-50' : 'text-stone-500 dark:text-stone-400'}`}>
            <span className={connectionTone}>{connectionLabel}</span>
            {syncStatusLabel && (
              <span className="basis-full text-stone-600 dark:text-stone-400">
                {syncStatusLabel}
              </span>
            )}
            {queuedCount > 0 && (
              <Link
                to="/farmer/diagnose"
                className="font-mono tabular-nums text-amber-700 dark:text-amber-400 hover:underline"
              >
                {queuedCount} {t('pendingDiagnosesLabel')}
              </Link>
            )}
          </div>}
          {!sidebarCollapsed && !isOnline && connectionStatus !== 'checking' && (
            <p className="px-1 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
              {t('offlineFeaturesUnavailable')}
            </p>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className={`w-full flex items-center justify-center gap-2 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${effectiveRole === 'farmer' ? 'border-white/30 text-white hover:bg-red-500/20' : 'text-stone-700 dark:text-stone-300 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 border-stone-200 dark:border-stone-800'} ${sidebarCollapsed ? 'px-2' : 'px-3'}`}
          >
            <LogOut className="w-3.5 h-3.5" />
            {!sidebarCollapsed && <span>{t('signOut')}</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 transition-[margin-left] duration-200 ${sidebarCollapsed ? 'lg:ml-[72px]' : effectiveRole === 'farmer' ? 'lg:ml-[224px]' : 'lg:ml-[264px]'}`}>
        {/* Top Header */}
        <header className={`${effectiveRole === 'farmer' ? `fixed inset-x-0 top-0 z-40 md:relative md:inset-auto md:top-auto md:sticky md:z-20 lg:fixed lg:right-0 lg:top-0 ${sidebarCollapsed ? 'lg:left-[72px]' : 'lg:left-[224px]'}` : 'sticky top-0 z-20'} flex min-h-16 items-center justify-between gap-2 px-4 py-2.5 sm:gap-4 sm:px-6 ${effectiveRole === 'farmer' ? 'flex-wrap border-b border-slate-100 bg-white/95 dark:border-stone-800 dark:bg-[#0C1310]/95' : 'border-b border-stone-200 bg-[#FAF8F5]/95 dark:border-stone-800 dark:bg-[#0C1310]/95'}`}>
          {effectiveRole === 'farmer' && (
            <div className="hidden min-w-0 items-center gap-3 lg:flex">
              <MaizeLogo className="h-8 w-8 shrink-0" />
              <span className="font-bold text-slate-900 dark:text-stone-100">MaizeCare AI</span>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${isOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                • {isOnline ? (language === 'am' ? 'በመስመር ላይ' : 'Online') : 'Offline'}
              </span>
            </div>
          )}
          {effectiveRole === 'farmer' && (
            <Link to="/farmer/dashboard" className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 lg:hidden" aria-label={t('brandName')}>
              <MaizeLogo className="h-8 w-8 shrink-0" />
              <span className="truncate text-sm font-bold tracking-tight text-[#14532D] dark:text-emerald-200">{t('brandName')}</span>
            </Link>
          )}
          <div className={`min-w-0 items-center gap-3 ${effectiveRole === 'farmer' ? 'hidden lg:flex' : 'flex'}`}>
            {effectiveRole !== 'farmer' && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 rounded-lg text-stone-700 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
                aria-label={language === 'am' ? 'የዳሰሳ ምናሌን ክፈት' : 'Open navigation menu'}
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400 truncate">
              <span className="font-medium text-stone-700 dark:text-stone-300">{roleLabel}</span>
              <span aria-hidden="true">/</span>
              <span className="text-stone-900 dark:text-stone-100 font-semibold truncate">{pageTitle}</span>
            </div>
          </div>

          <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-3">
            {effectiveRole === 'farmer' && (
              <input
                type="search"
                placeholder={language === 'am' ? 'ፈልግ...' : 'Search...'}
                className="hidden h-10 w-48 rounded-full border border-slate-100 bg-slate-50 px-4 text-xs text-slate-700 outline-none focus:border-emerald-300 focus:ring-2 focus:ring-emerald-100 lg:block"
              />
            )}
            {effectiveRole && (
              <div className="relative">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleNotificationPanel();
                  }}
                  aria-label={t('notificationsTitle')}
                  aria-expanded={notificationPanelOpen}
                  aria-controls="farmer-notification-center"
                  className="relative inline-flex h-11 w-11 items-center justify-center rounded-full text-stone-700 transition-colors hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:text-stone-200 dark:hover:bg-emerald-950/40 dark:focus-visible:ring-emerald-400 lg:h-10 lg:w-10 lg:rounded-xl lg:border lg:border-stone-200 lg:bg-white lg:shadow-sm dark:lg:border-stone-700 dark:lg:bg-stone-900"
                >
                  <Bell className="h-4 w-4" />
                  {notificationCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-[#FAF8F5] dark:ring-[#0C1310]">
                      {notificationCount > 99 ? '99+' : notificationCount}
                    </span>
                  )}
                </button>

                {notificationPanelOpen && (
                  <section id="farmer-notification-center" aria-label={t('notificationsTitle')} onClick={(event) => event.stopPropagation()} className="fixed inset-x-2 top-[4.5rem] bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-h-[min(78vh,720px)] w-auto max-w-[460px] flex-col overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-2xl shadow-stone-900/15 ring-1 ring-black/5 dark:border-stone-800 dark:bg-[#101814] dark:shadow-black/40 dark:ring-white/5 lg:absolute lg:inset-x-auto lg:bottom-auto lg:right-0 lg:top-[calc(100%+0.75rem)] lg:w-[min(92vw,460px)]">
                    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-200 bg-stone-50/80 px-4 py-3.5 dark:border-stone-800 dark:bg-stone-900/60 sm:px-5">
                      {selectedNotification ? (
                        <button type="button" onClick={() => setSelectedNotificationId(null)} className="inline-flex items-center gap-2 rounded-md text-sm font-semibold text-stone-900 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:text-stone-100 dark:hover:text-emerald-300" aria-label={t('notificationsBack')}>
                          <ArrowLeft className="h-4 w-4" />
                          {t('notificationsBack')}
                        </button>
                      ) : (
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-stone-900 dark:text-stone-100">{t('notificationsTitle')}</div>
                          <div className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{notificationCount > 0 ? `${notificationCount} ${t('notificationsUnread').toLowerCase()}` : t('notificationsRead')}</div>
                        </div>
                      )}
                      <div className="flex shrink-0 items-center gap-1">
                        {!selectedNotification && notificationCount > 0 && (
                          <button type="button" onClick={handleMarkAllRead} className="rounded-lg px-2.5 py-2 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:text-emerald-300 dark:hover:bg-emerald-950/60 dark:focus-visible:ring-emerald-400">
                            {t('notificationsMarkAllRead')}
                          </button>
                        )}
                        <button type="button" onClick={() => setNotificationPanelOpen(false)} className="inline-flex h-10 w-10 items-center justify-center rounded-full text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:hover:bg-stone-800 dark:hover:text-white" aria-label={language === 'am' ? 'ማሳወቂያዎችን ዝጋ' : 'Close notifications'}>
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    {notificationError && <div role="alert" className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100"><span>{t('notificationsLoadError')}</span><button type="button" disabled={!isOnline} onClick={() => void loadNotifications()} className="shrink-0 font-semibold underline disabled:opacity-50">{t('notificationsRetry')}</button></div>}
                    {notificationActionError && <div role="alert" className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-100">{t('notificationsReadError')}</div>}
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      {notificationsLoading ? (
                        <div className="p-4 text-sm text-stone-500 dark:text-stone-400" role="status">{t('notificationsLoading')}</div>
                      ) : selectedNotification ? (
                        <article aria-labelledby="notification-detail-title" className="p-5 sm:p-6">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-semibold text-stone-700 dark:bg-stone-800 dark:text-stone-200">{notificationCategory(selectedNotification.notification_type)}</span>
                            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${selectedNotification.is_read ? 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300' : 'bg-emerald-700 text-white'}`}>{selectedNotification.is_read ? t('notificationsRead') : t('notificationsUnread')}</span>
                          </div>
                          <h3 id="notification-detail-title" className="mt-4 break-words text-lg font-semibold text-stone-900 dark:text-stone-100">{selectedNotification.title}</h3>
                          <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">{notificationDate(selectedNotification.created_at)}</p>
                          <p className="mt-5 whitespace-pre-line break-words text-sm leading-relaxed text-stone-700 dark:text-stone-300">{selectedNotification.message}</p>
                        </article>
                      ) : notifications.length === 0 ? (
                        notificationError ? null : <div className="p-6 text-center text-sm text-stone-500 dark:text-stone-400">{t('notificationsEmpty')}</div>
                      ) : (
                        <ul className="space-y-2 p-2.5 sm:p-3">
                          {notifications.map((item) => {
                            const { Icon, tone } = notificationVisual(item.notification_type);
                            return (
                            <li key={item.id}>
                              <button
                                type="button"
                                onClick={() => void handleNotificationClick(item)}
                                aria-label={`${item.title}. ${notificationCategory(item.notification_type)}. ${item.is_read ? t('notificationsRead') : t('notificationsUnread')}`}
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
                                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.is_read ? 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300' : 'bg-emerald-700 text-white'}`}>{item.is_read ? t('notificationsRead') : t('notificationsUnread')}</span>
                                    </div>
                                    <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">{notificationCategory(item.notification_type)}</div>
                                    <p className="mt-2 line-clamp-2 whitespace-pre-line break-words text-sm leading-relaxed text-stone-700 dark:text-stone-300">{item.message}</p>
                                    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-stone-500 dark:text-stone-400"><span className="inline-flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5" aria-hidden="true" />{notificationDate(item.created_at)}</span><span className="font-semibold text-emerald-800 transition-colors group-hover:text-emerald-950 group-focus-visible:text-emerald-950 dark:text-emerald-300 dark:group-hover:text-emerald-200">{t('notificationsOpen')} <span aria-hidden="true">→</span></span></div>
                                  </div>
                                </div>
                              </button>
                            </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </section>
                )}
              </div>
            )}
            {routePreviewRole && !user && (
              <div className="hidden sm:flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
                <span>UI Preview ({routePreviewRole})</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => {
                    const next =
                      routePreviewRole === 'farmer'
                        ? 'extension_agent'
                        : routePreviewRole === 'extension_agent'
                        ? 'admin'
                        : 'farmer';
                    setRoutePreviewRole(next);
                    navigate(
                      next === 'admin'
                        ? '/admin/dashboard'
                        : next === 'extension_agent'
                        ? '/extension/dashboard'
                        : '/farmer/dashboard'
                    );
                  }}
                  className="underline hover:no-underline cursor-pointer whitespace-nowrap"
                >
                  Switch Role
                </button>
              </div>
            )}
            {effectiveRole === 'farmer' && !actions && (
              <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (window.matchMedia('(max-width: 767px)').matches) {
                    setMobileProfileOpen(true);
                  } else {
                    navigate('/farmer/profile');
                  }
                }}
                aria-label={t('navProfile')}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-[#14532D] transition-colors hover:bg-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 dark:bg-emerald-950 dark:text-emerald-200 dark:hover:bg-emerald-900"
              >
                {(user?.full_name || user?.name || user?.phone_number || 'F').trim().charAt(0).toUpperCase()}
              </button>
              <span className="hidden max-w-24 truncate text-xs font-semibold text-slate-700 lg:block">
                {user?.full_name || user?.name || 'Farmer'}
              </span>
              </div>
            )}
            {effectiveRole !== 'farmer' && actions}
          </div>
          {effectiveRole === 'farmer' && actions && (
            <div className="w-full min-w-0 basis-full justify-end sm:flex sm:w-auto sm:basis-auto sm:flex-1 lg:flex-none">
              {actions}
            </div>
          )}
        </header>

        {effectiveRole && (
          <div
            className="fixed inset-x-0 top-16 z-30 border-b border-stone-200/70 bg-white/95 px-4 py-2 text-xs dark:border-stone-800 dark:bg-[#101814]/95 md:relative md:inset-auto md:top-auto md:px-6 lg:hidden"
            role="status"
            aria-live="polite"
          >
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <span className={`inline-flex items-center gap-1.5 font-medium ${connectionTone}`}>
                {offlineSyncStatus === 'syncing' ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : isOnline ? (
                  <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {connectionLabel}
              </span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {syncStatusLabel && (
                  <span className="text-stone-600 dark:text-stone-300">
                    {syncStatusLabel}
                  </span>
                )}
                {queuedCount > 0 && (
                  <Link
                    to="/farmer/diagnose"
                    className="font-medium text-amber-800 hover:underline dark:text-amber-300"
                  >
                    {queuedCount} {t('pendingDiagnosesLabel')}
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="relative w-72 max-w-[85vw] bg-white dark:bg-[#101814] h-full flex flex-col z-10 border-r border-stone-200 dark:border-stone-800">
              <div className="px-5 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <MaizeLogo className="w-6 h-6" />
                  <span className="font-bold text-sm font-display">{t('brandName')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                  aria-label="Close navigation menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                {activeNav.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname === item.to;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium ${
                        active
                          ? 'bg-emerald-900 text-white'
                          : 'text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{t(item.labelKey)}</span>
                    </Link>
                  );
                })}
              </nav>

              <div className="p-4 border-t border-stone-200 dark:border-stone-800 space-y-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLanguage(language === 'en' ? 'am' : 'en')}
                    className="flex-1 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700"
                  >
                    {language === 'en' ? 'አማርኛ' : 'English'}
                  </button>
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="flex-1 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700"
                  >
                    {theme === 'light' ? t('darkTheme') : t('lightTheme')}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full py-2 text-xs font-medium text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/50 rounded-lg"
                >
                  {t('signOut')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Page Viewport */}
        <main className={`flex-1 min-w-0 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 ${effectiveRole === 'farmer' ? 'pt-[7.25rem] md:pt-5 lg:pt-[6rem] pb-24 md:pb-6' : 'pt-5 pb-5 sm:pt-8 sm:pb-8'}`}>
          <div className="mb-6 flex min-w-0 flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
            <div>
              <h1 className="break-words text-2xl font-bold tracking-tight text-[#17231C] dark:text-stone-100 font-display sm:text-3xl">
                {pageTitle}
              </h1>
              {subtitle && (
                <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-400 max-w-3xl leading-relaxed">
                  {pageSubtitle}
                </p>
              )}
            </div>
            {queuedCount > 0 && effectiveRole === 'farmer' && (
              <Link
                to="/farmer/diagnose"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-amber-900 dark:text-amber-200 bg-amber-100/80 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-lg whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="tabular-nums">{queuedCount} {t('offlineItemsAwaitingSync')}</span>
              </Link>
            )}
          </div>

          {children}
        </main>
      </div>
      {effectiveRole === 'farmer' && (
        <nav
          aria-label={language === 'am' ? 'የአርሶ አደር ዋና ዳሰሳ' : 'Farmer primary navigation'}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200/80 bg-white/95 px-2 pt-2 pb-[max(env(safe-area-inset-bottom),0.35rem)] shadow-[0_-8px_24px_rgba(28,25,23,0.08)] backdrop-blur-xl dark:border-stone-800 dark:bg-[#101814]/95 lg:hidden"
        >
          <div className="mx-auto grid max-w-xl grid-cols-5 items-end gap-1">
            {mobileFarmerNav.map(({ to, labelKey, icon: Icon, active, primary, important }) => {
              const mobileLabel =
                to === '/farmer/dashboard'
                  ? (language === 'am' ? 'ዳሽቦርድ' : 'Dashboard')
                  : to === '/farmer/weather'
                    ? (language === 'am' ? 'የአየር ሁኔታ' : 'Weather')
                  : to === '/farmer/diagnose'
                    ? (language === 'am' ? 'መርምር' : 'Scan Leaf')
                    : to === '/farmer/history'
                      ? (language === 'am' ? 'ታሪክ' : 'History')
                      : (language === 'am' ? 'ቀን መቁጠሪያ' : 'Calendar');
              return (
                <NavLink
                  key={to}
                  to={to}
                  aria-label={mobileLabel}
                  className={`${primary ? 'relative -translate-y-3' : 'relative'} flex min-h-11 flex-col items-center justify-center gap-1 rounded-full px-1 text-[10px] font-semibold leading-tight transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 dark:focus-visible:ring-emerald-400 ${
                    primary
                      ? `mx-auto h-16 w-16 min-h-16 rounded-full bg-emerald-700 text-white shadow-xl shadow-emerald-900/40 ring-4 ${active ? 'scale-105 ring-lime-200 dark:ring-lime-700' : 'ring-white dark:ring-[#101814]'}`
                      : active
                        ? 'mx-auto h-11 w-11 bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'
                        : important
                          ? 'mx-auto h-11 w-11 bg-amber-100 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:ring-amber-900'
                          : 'mx-auto h-11 w-11 bg-stone-50 text-stone-500 hover:bg-stone-100 dark:bg-stone-900 dark:text-stone-400 dark:hover:bg-stone-800'
                  }`}
                >
                  {!primary && active && (
                    <span className="absolute -top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-700 dark:bg-emerald-300" aria-hidden="true" />
                  )}
                  <Icon className={`${primary ? 'h-7 w-7' : 'h-5 w-5'} ${active ? 'scale-110' : ''} transition-transform`} aria-hidden="true" />
                  <span className={primary ? 'absolute top-full mt-1 whitespace-nowrap text-[9px] text-emerald-900 dark:text-emerald-200' : 'sr-only'}>{mobileLabel}</span>
                </NavLink>
              );
            })}
          </div>
        </nav>
      )}

      {effectiveRole === 'farmer' && mobileProfileOpen && (
        <div className="fixed inset-0 z-[70] md:hidden" role="dialog" aria-modal="true" aria-label={t('navProfile')}>
          <button
            type="button"
            className="absolute inset-0 h-full w-full bg-black/40"
            onClick={() => setMobileProfileOpen(false)}
            aria-label="Close profile menu"
          />
          <section className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-3 shadow-2xl dark:bg-[#101814]">
            <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-stone-300 dark:bg-stone-700" />
            <div className="flex items-center gap-3 border-b border-stone-200 pb-4 dark:border-stone-800">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-lg font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                {(user?.full_name || user?.name || 'F').trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold text-stone-900 dark:text-stone-100">
                  {user?.full_name || user?.name || user?.phone_number || 'Farmer'}
                </p>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                  {user?.kebele || user?.woreda || 'Abobo'}, {user?.region || 'Gambela'}
                </p>
              </div>
            </div>

            <div className="divide-y divide-stone-100 dark:divide-stone-800">
              <Link to="/farmer/profile" onClick={() => setMobileProfileOpen(false)} className="flex min-h-12 items-center gap-3 py-3 text-sm font-medium text-stone-700 dark:text-stone-300">
                <User className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                {language === 'am' ? 'የገበሬ መገለጫ' : 'Profile Settings'}
              </Link>
              <Link to="/messages" onClick={() => setMobileProfileOpen(false)} className="flex min-h-12 items-center gap-3 py-3 text-sm font-medium text-stone-700 dark:text-stone-300">
                <MessageSquare className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                {language === 'am' ? 'የግል መልዕክቶች' : 'Private Messages'}
              </Link>
              <Link to="/farmer/discussion" onClick={() => setMobileProfileOpen(false)} className="flex min-h-12 items-center gap-3 py-3 text-sm font-medium text-stone-700 dark:text-stone-300">
                <Users className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                {language === 'am' ? 'የውይይት መድረክ' : 'Community'}
              </Link>
            </div>

            <div className="mt-4 flex items-center gap-2">
              <button type="button" onClick={() => setLanguage('en')} className={`min-h-11 flex-1 rounded-lg border text-xs font-semibold ${language === 'en' ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : 'border-stone-200 text-stone-600 dark:border-stone-700 dark:text-stone-300'}`}>EN</button>
              <button type="button" onClick={() => setLanguage('am')} className={`min-h-11 flex-1 rounded-lg border text-xs font-semibold ${language === 'am' ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : 'border-stone-200 text-stone-600 dark:border-stone-700 dark:text-stone-300'}`}>አማርኛ</button>
              <button type="button" onClick={toggleTheme} aria-label={theme === 'light' ? t('darkTheme') : t('lightTheme')} className="flex h-11 w-11 items-center justify-center rounded-lg border border-stone-200 text-stone-700 dark:border-stone-700 dark:text-stone-300">
                {theme === 'light' ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (window.confirm(language === 'am' ? 'እርግጠኛ ነዎት መውጣት ይፈልጋሉ?' : 'Are you sure you want to log out?')) {
                  setMobileProfileOpen(false);
                  handleLogout();
                }
              }}
              className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-50 text-sm font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300"
            >
              <LogOut className="h-4 w-4" />
              {language === 'am' ? 'ውጣ' : 'Logout'}
            </button>
          </section>
        </div>
      )}
    </div>
  );
};
