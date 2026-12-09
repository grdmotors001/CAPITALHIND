import dynamic from 'next/dynamic';

const ClientApp = dynamic(() => import('../client/ClientApp'), { ssr: false });

export default function CatchAllPage() {
  return <ClientApp />;
}
