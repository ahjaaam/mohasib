import Image from "next/image";

type LogoProps = { size?: number };

export function GmailLogo({ size = 24 }: LogoProps) {
  return <Image src="/images/gmail-logo-cropped.png" alt="" width={size} height={size} className="shrink-0 object-contain" />;
}

export function OutlookLogo({ size = 24 }: LogoProps) {
  return <Image src="/images/outlook-logo-cropped.png" alt="" width={size} height={size} className="shrink-0 object-contain" />;
}

export function YouCanLogo({ size = 28 }: LogoProps) {
  return <Image src="/images/youcan-logo.png" alt="" width={size} height={size} className="shrink-0 rounded-md object-contain" />;
}

export function ManzaLogo({ size = 28 }: LogoProps) {
  return <Image src="/images/manza-logo.jpeg" alt="" width={size} height={size} className="shrink-0 rounded-md object-contain" />;
}
