import AppRoutes from './routes/AppRoutes';
import ThemeToggle from './components/ThemeToggle';
import { initTheme, initSidebarCollapsed } from './utils/theme';

// Runs only in the browser (page is loaded with ssr: false)
initTheme();
initSidebarCollapsed();

export default function ClientApp() {
  return (
    <>
      <AppRoutes />
      <ThemeToggle />
    </>
  );
}
