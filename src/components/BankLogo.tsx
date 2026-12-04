import Image from "next/image";

const bankLogos = new Map([
  ["alakhdarbank", "al-akhdar-bank.png"],
  ["albaridbank", "al-barid-bank.png"],
  ["albarid", "al-barid-bank.png"],
  ["attijariwafabank", "attijariwafa-bank.png"],
  ["attijariwafa", "attijariwafa-bank.png"],
  ["bankalyousr", "bank-al-yousr.jpeg"],
  ["bankassafa", "bank-assafa.jpeg"],
  ["bankofafrica", "bank-of-africa.jpeg"],
  ["bankofafricabmce", "bank-of-africa.jpeg"],
  ["bmce", "bank-of-africa.jpeg"],
  ["banquepopulaire", "banque-populaire.jpeg"],
  ["banquepopulairebcp", "banque-populaire.jpeg"],
  ["bcp", "banque-populaire.jpeg"],
  ["bmci", "bmci.jpeg"],
  ["btibank", "bti-bank.webp"],
  ["cfgbank", "cfg-bank.jpeg"],
  ["cihbank", "cih-bank.png"],
  ["cih", "cih-bank.png"],
  ["creditagricoledumaroc", "credit-agricole-du-maroc.jpeg"],
  ["creditdumaroc", "credit-du-maroc.png"],
  ["creditdemaroc", "credit-du-maroc.png"],
  ["cdm", "credit-du-maroc.png"],
  ["sahambank", "saham-bank.png"],
  ["umniabank", "umnia-bank.png"],
]);

export function bankLogo(bankName: string | null | undefined, size = 16) {
  const normalizedName = bankName?.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
  const file = normalizedName && bankLogos.get(normalizedName);
  return file ? (
    <Image src={`/images/banks/${file}`} alt="" width={size} height={size}
      className="shrink-0 rounded object-contain" />
  ) : undefined;
}
