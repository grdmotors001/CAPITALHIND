import Head from 'next/head';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../client/styles.css';

export default function App({ Component, pageProps }) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Capital Hind Finance — Portal</title>
      </Head>
      <Component {...pageProps} />
    </>
  );
}
