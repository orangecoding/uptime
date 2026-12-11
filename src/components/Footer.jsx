export default function Footer() {
  return (
    <footer className="flex items-center justify-between border-t border-line px-5 py-3 text-xs text-muted">
      <span className="font-mono tabular-nums">v{__APP_VERSION__}</span>
      <span>Made with ❤️ by Christian</span>
    </footer>
  );
}
