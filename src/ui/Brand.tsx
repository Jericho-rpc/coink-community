import './site172.css';
export function Brand({ size = 26 }: { size?: number }) {
  return (
    <span role="img" aria-label="CoinK" className="ck-brand" style={{ fontSize: size }}>
      <i />
      <b />
    </span>
  );
}
