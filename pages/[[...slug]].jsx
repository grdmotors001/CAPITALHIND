import dynamic from 'next/dynamic';
import AppLoader from '../client/components/AppLoader';

const ClientApp = dynamic(() => import('../client/ClientApp'), { ssr: false, loading: () => <AppLoader /> });

export default function CatchAllPage() {
  return <ClientApp />;
}
