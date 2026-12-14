// QR code for the join link [S-5]
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { API_ENV, IS_LIVE } from "../api";

export const joinLink = (code: string) =>
  `${location.origin}${location.pathname}?${IS_LIVE ? "" : `api=${API_ENV}&`}code=${code}`;

export default function QR({ code, size = 220 }: { code: string; size?: number }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    QRCode.toString(joinLink(code), { type: "svg", margin: 1, color: { dark: "#0E1424", light: "#F7F4EE" } }).then(setSvg);
  }, [code]);
  return <div className="overflow-hidden rounded-xl" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
