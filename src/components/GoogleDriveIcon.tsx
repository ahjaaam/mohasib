import Image from "next/image";

export default function GoogleDriveIcon({
  size = 18,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <Image
      src="/images/google-drive-logo-cropped.png"
      alt=""
      className={className}
      width={size}
      height={size}
      style={{ objectFit: "contain" }}
    />
  );
}
