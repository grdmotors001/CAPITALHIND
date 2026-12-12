// Full-screen loading page, shown while the portal is being downloaded.
export default function AppLoader() {
  return (
    <div className="app-loader" role="status">
      <img src="/capital-hind-logo.png" alt="Capital Hind Finance Private Limited" />
      <div className="app-loader-bar" aria-hidden="true"><i /></div>
      <span>Loading…</span>
    </div>
  );
}
