import React, { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Header from './Header';
import Footer from './Footer';
import BackToTop from './BackToTop';

const Layout: React.FC = () => {
  const location = useLocation();
  const isPasswordReset = location.pathname === '/reset-password';
  const isHome = location.pathname === '/';

  useEffect(() => {
    // Leave explicit section navigation to the destination page.
    if (!location.hash && !location.state?.scrollToContact) window.scrollTo(0, 0);
  }, [location.pathname, location.hash, location.state?.scrollToContact]);

  return (
    <div className="min-h-screen bg-dark-300 flex flex-col">
      {!isPasswordReset && <Header inFlow={isHome} />}
      <main className={`flex-grow ${isPasswordReset || isHome ? '' : 'pt-20'}`}>
        <Outlet />
      </main>
      {!isPasswordReset && <Footer />}
      {!isPasswordReset && <BackToTop />}
    </div>
  );
};

export default Layout;
