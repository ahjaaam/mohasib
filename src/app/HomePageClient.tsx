import Image from "next/image";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import PublicNavbar from "@/components/PublicNavbar";
import { HomeFooter } from "@/components/PublicFooter";
import { whatsappUrl } from "@/lib/public-urls";

const heroButtonClassName = "!min-h-11 !px-4 !text-sm focus-visible:!outline-marketing-on-ink sm:!min-h-12 sm:!px-5 sm:!text-base";

export default function HomePageClient() {
  return (
    <VStack className="isolate min-h-svh bg-astryx-surface">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-6 focus:top-4 focus:z-50 focus:bg-marketing-ink focus:px-4 focus:py-3 focus:text-marketing-on-ink"
      >
        Aller au contenu principal
      </a>
      <VStack className="relative before:pointer-events-none before:absolute before:inset-x-0 before:-bottom-24 before:top-0 before:bg-marketing-hero sm:before:-bottom-48 lg:before:-bottom-64">
        <PublicNavbar variant="home" reserveSpace={false} />

        <main id="main-content" tabIndex={-1} className="relative mx-auto w-full max-w-6xl px-6 pb-12 pt-24 sm:px-8 sm:pb-16 lg:pb-20 lg:pt-16">
          <Grid align="center" gap={8} className="!grid-cols-1 lg:!grid-cols-12">
            <VStack gap={8} className="lg:col-span-7">
              <Heading
                level={1}
                type="display-1"
                weight="medium"
                color="inherit"
                textWrap="pretty"
                className="!text-3xl !leading-tight !tracking-tight text-marketing-on-ink sm:!text-4xl xl:!text-5xl"
              >
                Le comptable en ligne qui vous simplifie vraiment la vie
              </Heading>
              <Text as="p" type="body" color="inherit" className="!text-marketing-muted sm:!text-lg">
                Création d&apos;entreprise, comptabilité et solutions technologiques. Des services pensés pour les entrepreneurs, les entreprises et les cabinets comptables.
              </Text>
              <HStack gap={2} wrap="wrap" className="home-workspace-actions">
                <Button
                  href={whatsappUrl("Bonjour, je souhaite prendre rendez-vous avec Mohasib.")}
                  label="Prendre un RDV"
                  variant="primary"
                  size="lg"
                  className={heroButtonClassName}
                />
                <Button
                  href={whatsappUrl("Bonjour, je souhaite être accompagné pour créer mon entreprise.")}
                  label="Créer mon entreprise"
                  variant="secondary"
                  size="lg"
                  className={heroButtonClassName}
                />
              </HStack>
            </VStack>
            <Image
              src="/images/mohasib-hero-transparent.png"
              alt="Aperçu de Mohasib avec les achats, la trésorerie et le rapprochement bancaire."
              width={1312}
              height={1199}
              unoptimized
              className="h-auto w-full max-w-md lg:col-span-5"
            />
          </Grid>
        </main>
      </VStack>
      <section aria-label="Découvrez le tableau de bord Mohasib" className="pb-12 sm:pb-20">
        <figure className="home-monitor relative mx-auto w-full max-w-6xl px-6 after:mx-auto after:block after:h-20 after:w-1/3 after:bg-gradient-to-b after:from-neutral-400 after:via-neutral-300 after:to-transparent after:content-[''] sm:px-8 sm:after:h-48">
          <Image
            src="/images/mohasib-dashboard-preview.png"
            alt="Tableau de bord Mohasib affichant la synthèse de l’activité, la facturation, les dépenses et les encaissements."
            width={2940}
            height={1674}
            sizes="(max-width: 639px) calc(100vw - 3rem), (max-width: 1151px) calc(100vw - 4rem), 68rem"
            className="h-auto w-full rounded-lg border-4 border-solid border-marketing-ink shadow-xl sm:rounded-xl sm:border-8"
          />
        </figure>
      </section>
      <HomeFooter />
    </VStack>
  );
}
