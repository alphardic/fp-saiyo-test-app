/** 上の帯の左端(ロゴとアプリ名)。押すとその場所のトップへ戻る */
export default function HeaderBrand({ href }: { href: string }) {
  return (
    <a href={href} className="hdr-brand">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="" />
      <span>
        <b>金融リテラシーチェックテスト</b>
        <small>Supported by Alpha Financial Planners</small>
      </span>
    </a>
  );
}
