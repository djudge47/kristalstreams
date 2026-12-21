import { lazy, Suspense, type ComponentType } from 'react';
import { BrowserRouter as Router, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { suppressInstallPrompt } from '../_shared/ks-existing-customer-navigation.js';
import InstallPrompt from './components/InstallPrompt';
import Layout from './components/Layout';
import NotFound from './pages/NotFound';
import {checkoutReviewEnabled,checkoutUiEnabled,pilotCheckoutUiEnabled,paymentStatusUiEnabled} from './lib/liveCheckoutFlags';

function lazyRetry<Props extends object>(importFn: () => Promise<{ default: ComponentType<Props> }>) {
  return lazy(async () => {
    try {
      const module = await importFn();
      sessionStorage.removeItem('chunk-reload');
      return module;
    } catch (error) {
      const hasReloaded = sessionStorage.getItem('chunk-reload') === 'true';
      if (!hasReloaded) {
        sessionStorage.setItem('chunk-reload', 'true');
        window.location.reload();
        return { default: () => null };
      }

      console.error('Lazy page failed after recovery reload:', error);
      sessionStorage.removeItem('chunk-reload');
      return {
        default: () => (
          <div className="flex min-h-screen items-center justify-center bg-gray-900 px-6 text-white">
            <div className="max-w-md text-center">
              <h1 className="mb-3 text-2xl font-semibold">Page could not load</h1>
              <p className="mb-6 text-gray-300">Kristal Streams could not load this screen. Please refresh and try again.</p>
              <button onClick={() => window.location.reload()} className="rounded-lg bg-red-600 px-6 py-3 font-medium hover:bg-red-700">Refresh Page</button>
            </div>
          </div>
        ),
      };
    }
  });
}

const pages = {
  Home: lazyRetry(() => import('./pages/Home')),
  Pricing: lazyRetry(() => import('./pages/Pricing')),
  Support: lazyRetry(() => import('./pages/Support')),
  FreeTrial: lazyRetry(() => import('./pages/FreeTrial')),
  TrialConnectedPreview: lazyRetry(() => import('./pages/TrialConnectedPreview')),
  TrialPilot: lazyRetry(() => import('./pages/TrialPilot')),
  TrialPublic: lazyRetry(() => import('./pages/TrialPublic')),
  StreamingCredentialPreview: lazyRetry(() => import('./pages/StreamingCredentialPreview')),
  ExistingCustomers: lazyRetry(() => import('./pages/ExistingCustomers')),
  ConnectExistingCustomer: lazyRetry(() => import('./pages/ConnectExistingCustomer')),
  Login: lazyRetry(() => import('./pages/Login')),
  Register: lazyRetry(() => import('./pages/Register')),
  VerifyEmail: lazyRetry(() => import('./pages/VerifyEmail')),
  ResetPassword: lazyRetry(() => import('./pages/ResetPassword')),
  ForgotPassword: lazyRetry(() => import('./pages/ForgotPassword')),
  Dashboard: lazyRetry(() => import('./pages/Dashboard')),
  RecoveryCheckout: lazyRetry(() => import('./pages/RecoveryCheckout')),
  PaymentSuccess: lazyRetry(() => import('./pages/PaymentSuccess')),
  LandingPage: lazyRetry(() => import('./pages/LandingPage')),
  StandaloneLanding: lazyRetry(() => import('./pages/StandaloneLanding')),
  Privacy: lazyRetry(() => import('./pages/Privacy')),
  Accessibility: lazyRetry(() => import('./pages/Accessibility')),
  Terms: lazyRetry(() => import('./pages/Terms')),
  RefundPolicy: lazyRetry(() => import('./pages/RefundPolicy')),
  Testimonials: lazyRetry(() => import('./pages/Testimonials')),
  CookiePolicy: lazyRetry(() => import('./pages/CookiePolicy')),
  KnowledgeBase: lazyRetry(() => import('./pages/KnowledgeBase')),
  LivePaymentReturn: lazyRetry(() => import('./pages/LivePaymentReturn')),
  LiveCheckoutReview: lazyRetry(() => import('./pages/LiveCheckoutReview')),
  CheckoutPage: lazyRetry(() => import('./pages/pricing/CheckoutPage')),
  PPV: lazyRetry(() => import('./pages/PPV')),
  ContentDetail: lazyRetry(() => import('./pages/ContentDetail')),
  PlayerDemo: lazyRetry(() => import('./pages/PlayerDemo')),
  AboutUs: lazyRetry(() => import('./pages/AboutUs')),
  OurServices: lazyRetry(() => import('./pages/OurServices')),
  DownloadApp: lazyRetry(() => import('./pages/DownloadApp')),
  News: lazyRetry(() => import('./pages/News')),
  BasicPlan: lazyRetry(() => import('./pages/pricing/BasicPlan')),
  StandardPlan: lazyRetry(() => import('./pages/pricing/StandardPlan')),
  PremiumPlan: lazyRetry(() => import('./pages/pricing/PremiumPlan')),
  UltimatePlan: lazyRetry(() => import('./pages/pricing/UltimatePlan')),
  AdultPlan: lazyRetry(() => import('./pages/pricing/AdultPlan')),
  BronzePlan: lazyRetry(() => import('./pages/pricing/BronzePlan')),
  SilverPlan: lazyRetry(() => import('./pages/pricing/SilverPlan')),
  GoldPlan: lazyRetry(() => import('./pages/pricing/GoldPlan')),
  PlatinumPlan: lazyRetry(() => import('./pages/pricing/PlatinumPlan')),
};

const supportPages = {
  GettingStarted: lazyRetry(() => import('./pages/support/GettingStarted')),
  Billing: lazyRetry(() => import('./pages/support/Billing')),
  StreamingHelp: lazyRetry(() => import('./pages/support/StreamingHelp')),
  DeviceSetup: lazyRetry(() => import('./pages/support/DeviceSetup')),
  NetworkHelp: lazyRetry(() => import('./pages/support/NetworkHelp')),
  SystemStatus: lazyRetry(() => import('./pages/support/SystemStatus')),
  Article: lazyRetry(() => import('./pages/support/Article')),
  SpeedTest: lazyRetry(() => import('./pages/support/SpeedTest')),
  Guide: lazyRetry(() => import('./pages/support/Guide')),
  AIChat: lazyRetry(() => import('./pages/support/AIChat')),
  AIFaq: lazyRetry(() => import('./pages/support/AIFaq')),
  ChatHistory: lazyRetry(() => import('./pages/support/ChatHistory')),
  AIHelp: lazyRetry(() => import('./pages/support/AIHelp')),
  FAQ: lazyRetry(() => import('./pages/support/FAQ')),
  Buffering: lazyRetry(() => import('./pages/support/Buffering')),
  LoginHelp: lazyRetry(() => import('./pages/support/LoginHelp')),
  SyncIssues: lazyRetry(() => import('./pages/support/SyncIssues')),
  AppCrashes: lazyRetry(() => import('./pages/support/AppCrashes')),
  TVSetup: lazyRetry(() => import('./pages/support/TVSetup')),
  MobileSetup: lazyRetry(() => import('./pages/support/MobileSetup')),
  ComputerSetup: lazyRetry(() => import('./pages/support/ComputerSetup')),
  ConsoleSetup: lazyRetry(() => import('./pages/support/ConsoleSetup')),
  Requirements: lazyRetry(() => import('./pages/support/Requirements')),
  Browsers: lazyRetry(() => import('./pages/support/Browsers')),
  Apps: lazyRetry(() => import('./pages/support/Apps')),
  Connection: lazyRetry(() => import('./pages/support/Connection')),
  Bandwidth: lazyRetry(() => import('./pages/support/Bandwidth')),
  NetworkTips: lazyRetry(() => import('./pages/support/NetworkTips')),
  Issues: lazyRetry(() => import('./pages/support/Issues')),
  Maintenance: lazyRetry(() => import('./pages/support/Maintenance')),
  StatusHistory: lazyRetry(() => import('./pages/support/StatusHistory')),
};

const clientPages = {
  Layout: lazyRetry(() => import('./pages/client/ClientLayout')),
  Account: lazyRetry(() => import('./pages/client/ClientAccount')),
  Subscription: lazyRetry(() => import('./pages/client/ClientSubscription')),
  Devices: lazyRetry(() => import('./pages/client/ClientDevices')),
  History: lazyRetry(() => import('./pages/client/ClientHistory')),
  Security: lazyRetry(() => import('./pages/client/ClientSecurity')),
  Settings: lazyRetry(() => import('./pages/client/ClientSettings')),
  Support: lazyRetry(() => import('./pages/client/ClientSupport')),
  NewTicket: lazyRetry(() => import('./pages/client/NewTicket')),
};

const adminPages = {
  DemoReelManager: lazyRetry(() => import('./pages/admin/DemoReelManager')),
  SliderManager: lazyRetry(() => import('./pages/admin/SliderManager')),
  Analytics: lazyRetry(() => import('./pages/admin/Analytics')),
  Layout: lazyRetry(() => import('./pages/admin/AdminLayout')),
  Dashboard: lazyRetry(() => import('./pages/admin/AdminDashboard')),
  RoombaConnection: lazyRetry(() => import('./pages/admin/RoombaConnection')),
  LiveFulfillment: lazyRetry(() => import('./pages/admin/LiveFulfillment')),
  PrepareSetup: lazyRetry(() => import('./pages/admin/PrepareSetup')),
  Tickets: lazyRetry(() => import('./pages/admin/SupportTickets')),
  Modules: lazyRetry(() => import('./pages/admin/AdminModules')),
  UnavailableModule: lazyRetry(() => import('./pages/admin/AdminModuleUnavailable')),
  CRM: lazyRetry(() => import('./pages/admin/CRMDashboard')),
  ProgrammingManager: lazyRetry(() => import('./pages/admin/ProgrammingManager')),
};

const LoadingFallback = () => <div className="flex min-h-screen items-center justify-center bg-gray-900 text-gray-300">Loading...</div>;

function AccountAwareInstallPrompt() {
  const { pathname, search } = useLocation();
  return suppressInstallPrompt(pathname, search) ? null : <InstallPrompt />;
}

function App() {
  const P = pages;
  const S = supportPages;
  const C = clientPages;
  const A = adminPages;

  return (
    <Router>
      <AccountAwareInstallPrompt />
      <Suspense fallback={<LoadingFallback />}>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<P.Home />} />
            <Route path="pricing" element={<P.Pricing />} />
            <Route path="pricing/basic" element={<P.BronzePlan />} />
            <Route path="pricing/standard" element={<P.SilverPlan />} />
            <Route path="pricing/premium" element={<P.GoldPlan />} />
            <Route path="pricing/ultimate" element={<P.PlatinumPlan />} />
            <Route path="pricing/adult" element={<P.AdultPlan />} />
            <Route path="pricing/bronze" element={<P.BronzePlan />} />
            <Route path="pricing/silver" element={<P.SilverPlan />} />
            <Route path="pricing/gold" element={<P.GoldPlan />} />
            <Route path="pricing/platinum" element={<P.PlatinumPlan />} />
            <Route path="checkout" element={checkoutReviewEnabled||checkoutUiEnabled?<P.LiveCheckoutReview />:<PaymentUnavailable />} />
            <Route path="recovery-checkout" element={<PaymentUnavailable />} />
            <Route path="pilot-checkout" element={checkoutReviewEnabled||pilotCheckoutUiEnabled?<P.LiveCheckoutReview pilot />:<PaymentUnavailable />} />
            <Route path="payment-success" element={checkoutReviewEnabled||paymentStatusUiEnabled?<P.LivePaymentReturn />:<PaymentUnavailable />} />
            <Route path="support" element={<P.Support />} />
            <Route path="knowledge-base" element={<P.KnowledgeBase />} />
            <Route path="free-trial" element={import.meta.env.VITE_KS_TRIAL_PREVIEW==='1' ? <P.TrialConnectedPreview /> : import.meta.env.VITE_KS_PUBLIC_TRIAL_UI==='1' ? <P.TrialPublic /> : <TrialAvailability />} />
            <Route path="trial-pilot" element={<P.TrialPilot />} />
            {import.meta.env.VITE_KS_STREAMING_CREDENTIALS_PREVIEW==='1'&&<Route path="streaming-credentials-preview" element={<P.StreamingCredentialPreview />} />}
            <Route path="existing-customers" element={<P.ExistingCustomers />} />
            <Route path="existing-customers/connect" element={<P.ConnectExistingCustomer />} />
            <Route path="login" element={<P.Login />} />
            <Route path="register" element={<P.Register />} />
            <Route path="verify-email" element={<P.VerifyEmail />} />
            <Route path="reset-password" element={<P.ResetPassword />} />
            <Route path="forgot-password" element={<P.ForgotPassword />} />
            <Route path="dashboard" element={<P.Dashboard />} />
            <Route path="landing" element={<P.LandingPage />} />
            <Route path="standalone-landing" element={<P.StandaloneLanding />} />
            <Route path="privacy" element={<P.Privacy />} />
            <Route path="accessibility" element={<P.Accessibility />} />
            <Route path="terms" element={<P.Terms />} />
            <Route path="refund-policy" element={<P.RefundPolicy />} />
            <Route path="testimonials" element={<P.Testimonials />} />
            <Route path="cookies" element={<P.CookiePolicy />} />
            <Route path="ppv" element={<P.PPV />} />
            <Route path="content/:type/:id" element={<P.ContentDetail />} />
            <Route path="player-demo" element={<P.PlayerDemo />} />
            <Route path="about" element={<P.AboutUs />} />
            <Route path="services" element={<P.OurServices />} />
            <Route path="download-app" element={<P.DownloadApp />} />
            <Route path="news" element={<P.News />} />
            <Route path="support/ai-chat" element={<Navigate to="/support" replace />} />
            <Route path="support/ai-faq" element={<Navigate to="/support/faq" replace />} />
            <Route path="support/chat-history" element={<Navigate to="/client/support" replace />} />
            <Route path="support/ai-help" element={<Navigate to="/support" replace />} />
            <Route path="support/getting-started" element={<S.GettingStarted />} />
            <Route path="support/billing" element={<S.Billing />} />
            <Route path="support/streaming" element={<S.StreamingHelp />} />
            <Route path="support/technical" element={<Navigate to="/support/streaming" replace />} />
            <Route path="support/faq" element={<S.FAQ />} />
            <Route path="support/buffering" element={<S.Buffering />} />
            <Route path="support/login-help" element={<S.LoginHelp />} />
            <Route path="support/sync-issues" element={<S.SyncIssues />} />
            <Route path="support/app-crashes" element={<S.AppCrashes />} />
            <Route path="support/tv-setup" element={<S.TVSetup />} />
            <Route path="support/mobile-setup" element={<S.MobileSetup />} />
            <Route path="support/computer-setup" element={<S.ComputerSetup />} />
            <Route path="support/console-setup" element={<S.ConsoleSetup />} />
            <Route path="support/devices" element={<S.DeviceSetup />} />
            <Route path="support/device-setup" element={<Navigate to="/support/devices" replace />} />
            <Route path="support/requirements" element={<S.Requirements />} />
            <Route path="support/browsers" element={<S.Browsers />} />
            <Route path="support/apps" element={<S.Apps />} />
            <Route path="support/speed-test" element={<S.SpeedTest />} />
            <Route path="support/connection" element={<S.Connection />} />
            <Route path="support/bandwidth" element={<S.Bandwidth />} />
            <Route path="support/network-tips" element={<S.NetworkTips />} />
            <Route path="support/network" element={<S.NetworkHelp />} />
            <Route path="support/status" element={<S.SystemStatus />} />
            <Route path="support/issues" element={<S.Issues />} />
            <Route path="support/maintenance" element={<S.Maintenance />} />
            <Route path="support/status-history" element={<S.StatusHistory />} />
            <Route path="support/article/:slug" element={<S.Article />} />
            <Route path="support/guide/:slug" element={<S.Guide />} />

            {/* Compatibility redirects for older Android/WebView builds. */}
            <Route path="account" element={<Navigate to="/client/account" replace />} />
            <Route path="subscription" element={<Navigate to="/client/subscription" replace />} />
            <Route path="devices" element={<Navigate to="/client/devices" replace />} />
            <Route path="history" element={<Navigate to="/client/history" replace />} />
            <Route path="security" element={<Navigate to="/client/security" replace />} />
            <Route path="settings" element={<Navigate to="/client/settings" replace />} />
            <Route path="support-history" element={<Navigate to="/client/support" replace />} />
            <Route path="new-ticket" element={<Navigate to="/client/support/new" replace />} />

            <Route path="client" element={<C.Layout />}>
              <Route index element={<Navigate to="account" replace />} />
              <Route path="account" element={<C.Account />} />
              <Route path="subscription" element={<C.Subscription />} />
              <Route path="devices" element={<C.Devices />} />
              <Route path="history" element={<C.History />} />
              <Route path="security" element={<C.Security />} />
              <Route path="settings" element={<C.Settings />} />
              <Route path="support" element={<C.Support />} />
              <Route path="support/new" element={<C.NewTicket />} />
              <Route path="*" element={<NotFound />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="admin" element={<A.Layout />}>
            <Route index element={<A.Dashboard />} />
            <Route path="roomba" element={<Navigate to="/admin/crm" replace />} />
            <Route path="setup" element={<Navigate to="/admin/crm" replace />} />
            <Route path="live-fulfillment" element={<Navigate to="/admin/crm" replace />} />
            <Route path="customers" element={<Navigate to="/admin/crm" replace />} />
            <Route path="tickets" element={<A.Tickets />} />
            <Route path="modules" element={<Navigate to="/admin" replace />} />
            <Route path="analytics" element={<A.Analytics />} />
            <Route path="slider" element={<A.SliderManager />} />
            <Route path="demo-reel" element={<A.DemoReelManager />} />
            <Route path="programs" element={<A.UnavailableModule />} />
            <Route path="crm" element={<A.CRM />} />
            <Route path="crm/programming" element={<A.ProgrammingManager />} />
            <Route path="crm/customer/:customerId" element={<A.CRM />} />
            <Route path="crm/contacts" element={<A.UnavailableModule />} />
            <Route path="crm/companies" element={<A.UnavailableModule />} />
            <Route path="crm/deals" element={<A.UnavailableModule />} />
            <Route path="crm/activities" element={<A.UnavailableModule />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </Router>
  );
}

export default App;


function PaymentUnavailable(){return <main className="min-h-screen bg-dark-300 px-6 py-16 text-white"><section className="mx-auto max-w-xl rounded-xl border border-gray-700 p-8"><h1 className="text-2xl font-bold">Online payments temporarily unavailable</h1><p className="mt-4 text-gray-300">Existing streaming subscriptions are unchanged. For a new subscription, renewal, or help with a previous payment, please contact support. Do not submit another payment if you already paid.</p><a className="mt-6 inline-block rounded-lg bg-primary px-5 py-3 font-semibold" href="/support">Contact support</a><a className="mt-4 block underline" href="/login">Sign in to your website account</a></section></main>;}

function TrialAvailability(){return <div className="min-h-screen bg-dark-300 px-6 py-16 text-white"><section className="mx-auto max-w-2xl rounded-xl border border-gray-700 bg-dark-100 p-8"><h1 className="text-3xl font-bold">Free trial availability</h1><p className="mt-4 leading-relaxed text-gray-300">Automatic online trial activation is currently unavailable. Contact Kristal Streams support to confirm whether a trial is available for your device. No payment or account change is made on this page.</p><div className="mt-6 flex flex-wrap gap-3"><Link to="/support#contact-section" className="rounded-lg bg-primary px-5 py-3 font-semibold">Ask support about a trial</Link><Link to="/pricing" className="rounded-lg border border-gray-600 px-5 py-3 font-semibold">View plans</Link><Link to="/support/devices" className="rounded-lg border border-gray-600 px-5 py-3 font-semibold">Device setup guides</Link></div></section></div>;}



