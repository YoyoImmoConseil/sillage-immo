import { Document, Image, Page, Text, View } from "@react-pdf/renderer";
import React from "react";
import type { CommercialSheetContent } from "@/lib/fiche-commerciale/content";
import {
  ADVICE_GAP,
  ADVICE_HEADING_HEIGHT,
  ADVICE_LINE_HEIGHT,
  ADVICE_SIZE,
  BAND_HEIGHT,
  COLUMN,
  DESCRIPTION_SIZE,
  DPE_LINE_HEIGHT,
  DPE_SCALES_HEIGHT,
  FOOTER_RULE_TOP,
  FOOTER_TEXT_TOP,
  HEADING_HEIGHT,
  SHEET_CONTENT_WIDTH,
  SHEET_MARGIN,
  SHEET_PAGE,
  SIDEBAR,
  SIDEBAR_METRICS,
  SIDEBAR_SIZE,
  descriptionLineHeight,
  px,
  type SheetLayout,
} from "@/lib/fiche-commerciale/layout";
import { COLORS, FONTS } from "@/lib/print/brand";
import {
  CLIMATE_LETTER_LIGHT,
  CLIMATE_SCALE_COLORS,
  DPE_CLASSES,
  ENERGY_LETTER_LIGHT,
  ENERGY_SCALE_COLORS,
  type DpeClass,
} from "@/lib/print/dpe";
import { QrCode, registerPrintFonts, type PrintImage, type PrintLogo } from "@/services/print/pdf-primitives";
import { fitPrintText, wrapPrintText, type PrintFontFace } from "@/services/print/text-metrics";

const RULE_COLOR = "#C9BFB6";

export type GalleryPhoto = { image: PrintImage; left: number; top: number; width: number; height: number };

/** Emplacements de la galerie : une grande photo, deux moyennes, puis deux ou trois petites. */
export const gallerySlots = (count: number) => {
  const columns = (columnCount: number, top: number, height: number) => {
    const width = (SHEET_CONTENT_WIDTH - (columnCount - 1) * px(8)) / columnCount;
    return Array.from({ length: columnCount }, (_, index) => ({
      left: SHEET_MARGIN + index * (width + px(8)),
      top: px(top),
      width,
      height: px(height),
    }));
  };
  return [...columns(1, 104, 436), ...columns(2, 548, 199), ...columns(count >= 6 ? 3 : 2, 755, 131)];
};

const FACES: Record<string, Record<400 | 700, PrintFontFace>> = {
  [FONTS.serif]: { 400: "serif-regular", 700: "serif-bold" },
  [FONTS.sans]: { 400: "sans-regular", 700: "sans-bold" },
  [FONTS.text]: { 400: "text-regular", 700: "text-bold" },
};

type LinesProps = {
  font: string;
  size: number;
  weight?: 400 | 700;
  color?: string;
  /** Haut de la première ligne, interligne compris (comme dans la maquette). */
  top: number;
  left: number;
  width: number;
  align?: "left" | "center" | "right";
  lineHeight?: number;
  letterSpacing?: number;
  lines: string[];
};

/** Lignes déjà découpées, posées une à une : react-pdf n'a plus rien à décider. */
const Lines = ({
  font,
  size,
  weight = 400,
  color = COLORS.navy,
  top,
  left,
  width,
  align = "left",
  lineHeight = 1.2,
  letterSpacing = 0,
  lines,
}: LinesProps) => {
  // Marge de sécurité : un arrondi de mesure ne doit pas créer de retour à la ligne.
  const slack = 8;
  const box = {
    left: align === "left" ? left : align === "right" ? left - slack : left - slack / 2,
    width: width + slack,
  };
  return (
    <>
      {lines.map((line, index) => (
        <Text
          key={`${index}-${line}`}
          style={{
            position: "absolute",
            top: top + index * size * lineHeight,
            ...box,
            fontFamily: font,
            fontWeight: weight,
            fontSize: size,
            lineHeight,
            letterSpacing,
            color,
            textAlign: align,
          }}
        >
          {/* Playfair dessine mal l'espace insécable ; la découpe est déjà faite. */}
          {font === FONTS.serif ? line.replace(/\u00a0/g, " ") : line}
        </Text>
      ))}
    </>
  );
};

const fitted = (font: string, weight: 400 | 700, text: string, size: number, min: number, width: number) =>
  fitPrintText(FACES[font][weight], text, size, min, width);

const Scale = ({
  label,
  value,
  selected,
  colors,
  light,
  left,
  top,
}: {
  label: string;
  value: string | null;
  selected: DpeClass;
  colors: Record<DpeClass, string>;
  light: Record<DpeClass, boolean>;
  left: number;
  top: number;
}) => (
  <>
    <Lines font={FONTS.sans} weight={700} size={px(8.5)} top={top} left={left} width={px(220)} lines={[label]} />
    {[...DPE_CLASSES]
      .sort((a, b) => Number(a === selected) - Number(b === selected))
      .map((letter) => {
        const index = DPE_CLASSES.indexOf(letter);
        const isSelected = letter === selected;
        const width = isSelected ? px(34) : px(26);
        const height = isSelected ? px(32) : px(23.8);
        const size = isSelected ? px(15) : px(10);
        const boxLeft = left + index * px(30) - (isSelected ? px(4) : 0);
        const boxTop = top + (isSelected ? px(13) : px(17));
        return (
          <React.Fragment key={letter}>
            <View
              style={{
                position: "absolute",
                left: boxLeft,
                top: boxTop,
                width,
                height,
                backgroundColor: colors[letter],
                borderWidth: isSelected ? px(2) : 0,
                borderColor: COLORS.navy,
              }}
            />
            <Lines
              font={FONTS.sans}
              weight={700}
              size={size}
              lineHeight={1}
              color={light[letter] ? COLORS.white : COLORS.navy}
              top={boxTop + (height - size) / 2}
              left={boxLeft}
              width={width}
              align="center"
              lines={[letter]}
            />
          </React.Fragment>
        );
      })}
    {value ? (
      <Lines font={FONTS.sans} weight={700} size={px(9)} top={top + px(48)} left={left} width={px(220)} lines={[value]} />
    ) : null}
  </>
);

const Footer = ({ text }: { text: string }) => {
  const size = 5.5;
  return (
    <>
      <View
        style={{ position: "absolute", left: SHEET_MARGIN, top: FOOTER_RULE_TOP, width: SHEET_CONTENT_WIDTH, height: 0.75, backgroundColor: RULE_COLOR }}
      />
      <Lines
        font={FONTS.text}
        size={size}
        lineHeight={1.3}
        top={FOOTER_TEXT_TOP}
        left={SHEET_MARGIN}
        width={SHEET_CONTENT_WIDTH}
        align="center"
        lines={wrapPrintText("text-regular", text, size, SHEET_CONTENT_WIDTH)}
      />
    </>
  );
};

const QrBlock = ({ modules, caption, left, top, size }: { modules: boolean[][]; caption: string; left: number; top: number; size: number }) => {
  // Marge blanche de quatre modules, exigée pour une lecture fiable.
  const quiet = modules.length > 0 ? (size * 4) / (modules.length + 8) : 0;
  return (
    <>
      <View style={{ position: "absolute", left, top, width: size, height: size, backgroundColor: COLORS.white }} />
      <QrCode modules={modules} left={left + quiet} top={top + quiet} size={size - 2 * quiet} />
      <Lines font={FONTS.sans} weight={700} size={px(7.5)} top={top + size + px(3)} left={left - px(20)} width={size + px(40)} align="center" lines={[caption]} />
    </>
  );
};

/** Bandeau marine des pages intérieures. */
const InnerBand = ({ logo, kicker, title }: { logo: PrintLogo; kicker: string; title: string }) => {
  const width = px(560);
  const size = fitted(FONTS.serif, 400, title.replace(/\u00a0/g, " "), px(14), px(9), width);
  return (
    <>
      <View style={{ position: "absolute", left: 0, top: 0, width: SHEET_PAGE.width, height: px(84), backgroundColor: COLORS.navy }} />
      <Image src={logo} style={{ position: "absolute", left: SHEET_MARGIN, top: px(8), width: px(75), height: px(68) }} />
      <Lines font={FONTS.sans} weight={700} size={px(9)} letterSpacing={px(2.25)} color={COLORS.sand} top={px(24)} left={px(754) - width} width={width} align="right" lines={[kicker]} />
      <Lines font={FONTS.serif} size={size} color={COLORS.sand} top={px(42)} left={px(754) - width} width={width} align="right" lines={[title]} />
    </>
  );
};

const Watermark = ({ label }: { label: string }) => (
  <Text
    fixed
    style={{
      position: "absolute",
      top: 400,
      left: -40,
      width: SHEET_PAGE.width + 80,
      textAlign: "center",
      fontFamily: FONTS.sans,
      fontWeight: 700,
      fontSize: 27,
      color: "#D7221F",
      opacity: 0.45,
      transform: "rotate(-32deg)",
    }}
  >
    {label}
  </Text>
);

export type CommercialSheetDocumentProps = {
  content: CommercialSheetContent;
  layout: SheetLayout;
  mainPhoto: PrintImage | null;
  gallery: GalleryPhoto[];
  logo: PrintLogo;
  qrModules: boolean[][];
  draftWatermark: string | null;
};

const FrontPage = ({ content, layout, mainPhoto, logo, qrModules }: CommercialSheetDocumentProps) => {
  const bandTop = layout.photoHeight;
  const titleWidth = px(450);
  const title = content.title.replace(/\u00a0/g, " ");
  let titleSize = px(23);
  let titleLines = wrapPrintText("serif-regular", title, titleSize, titleWidth);
  while (titleLines.length > 2 && titleSize > px(15)) {
    titleSize -= 0.25;
    titleLines = wrapPrintText("serif-regular", title, titleSize, titleWidth);
  }
  const kickerSpacing = px(1.2);
  const kickerSize = fitted(FONTS.sans, 700, content.kicker, px(10), px(7), titleWidth - content.kicker.length * kickerSpacing);
  const feeLines = content.feeLines.flatMap((line) => wrapPrintText("text-regular", line, px(9.5), px(260)));
  // Titre et prix centrés dans le bandeau, quel que soit leur nombre de lignes.
  const titleTop = bandTop + (BAND_HEIGHT - px(24) - titleLines.length * titleSize * 1.2) / 2;
  const priceTop = bandTop + (BAND_HEIGHT - px(54) - feeLines.length * px(9.5) * 1.35) / 2;
  const price = content.price.replace(/\u00a0/g, " ");

  const adviceTop =
    layout.contentTop + HEADING_HEIGHT + layout.descriptionLines.length * layout.descriptionSize * descriptionLineHeight(layout.descriptionSize) + ADVICE_GAP;

  const { sidebar } = layout;
  const sidebarLeft = SIDEBAR.left + SIDEBAR.padding;
  const sidebarWidth = SIDEBAR.width - 2 * SIDEBAR.padding;
  const sidebarStep = sidebar.size * SIDEBAR_SIZE.lineHeight;
  const highlightCount = sidebar.highlights.flat().length;
  const highlightsTop = layout.contentTop + SIDEBAR.padding;
  const factsTop =
    highlightsTop + (highlightCount > 0 ? SIDEBAR_METRICS.headingHeight + highlightCount * sidebarStep + SIDEBAR_METRICS.blockGap : 0);

  const { energy, contact } = content;
  const qrSize = px(92);
  const qrLeft = px(754) - qrSize;
  const contactLeft = px(526);
  const contactWidth = qrLeft - contactLeft - px(8);
  const contactLines = [contact.mobile, contact.email, content.agencyPhone].filter((line): line is string => Boolean(line));

  return (
    <>
      {mainPhoto ? (
        <Image src={mainPhoto} style={{ position: "absolute", left: 0, top: 0, width: SHEET_PAGE.width, height: layout.photoHeight, objectFit: "cover" }} />
      ) : null}
      <View style={{ position: "absolute", left: SHEET_MARGIN, top: 0, width: px(120), height: px(112), backgroundColor: COLORS.navy }} />
      <Image src={logo} style={{ position: "absolute", left: px(55), top: px(14), width: px(90), height: px(82) }} />

      <View style={{ position: "absolute", left: 0, top: bandTop, width: SHEET_PAGE.width, height: BAND_HEIGHT, backgroundColor: COLORS.navy }} />
      <Lines font={FONTS.sans} weight={700} size={kickerSize} letterSpacing={kickerSpacing} color={COLORS.sand} top={titleTop} left={SHEET_MARGIN} width={titleWidth} lines={[content.kicker]} />
      <Lines font={FONTS.serif} size={titleSize} lineHeight={1.2} color={COLORS.sand} top={titleTop + px(24)} left={SHEET_MARGIN} width={titleWidth} lines={titleLines} />
      <Lines font={FONTS.serif} weight={700} size={fitted(FONTS.serif, 700, price, px(40), px(24), px(252))} color={COLORS.sand} top={priceTop} left={px(494)} width={px(260)} align="right" lines={[price]} />
      <Lines
        font={FONTS.text}
        size={px(9.5)}
        lineHeight={1.35}
        color={COLORS.sand}
        top={priceTop + px(56)}
        left={px(494)}
        width={px(260)}
        align="right"
        lines={feeLines}
      />

      <Lines font={FONTS.serif} size={px(19)} top={layout.contentTop} left={COLUMN.left} width={COLUMN.width} lines={["Le bien"]} />
      <Lines font={FONTS.text} size={layout.descriptionSize} lineHeight={descriptionLineHeight(layout.descriptionSize)} top={layout.contentTop + HEADING_HEIGHT} left={COLUMN.left} width={COLUMN.width} lines={layout.descriptionLines} />

      {layout.adviceLines.length > 0 ? (
        <>
          <Lines font={FONTS.serif} size={px(15)} top={adviceTop} left={COLUMN.left} width={COLUMN.width} lines={["L’avis de votre conseiller Sillage"]} />
          <Lines font={FONTS.text} size={ADVICE_SIZE} lineHeight={ADVICE_LINE_HEIGHT} top={adviceTop + ADVICE_HEADING_HEIGHT} left={COLUMN.left} width={COLUMN.width} lines={layout.adviceLines} />
        </>
      ) : null}

      {sidebar.height > 0 ? (
        <View style={{ position: "absolute", left: SIDEBAR.left, top: layout.contentTop, width: SIDEBAR.width, height: sidebar.height, backgroundColor: COLORS.sand }} />
      ) : null}
      {highlightCount > 0 ? (
        <>
          <Lines font={FONTS.serif} size={px(15)} top={highlightsTop} left={sidebarLeft} width={sidebarWidth} lines={["Les points forts"]} />
          {sidebar.highlights.map((lines, index) => {
            const before = sidebar.highlights.slice(0, index).flat().length;
            const top = highlightsTop + SIDEBAR_METRICS.headingHeight + before * sidebarStep;
            return (
              <React.Fragment key={`${index}-${lines[0]}`}>
                <Lines font={FONTS.sans} size={sidebar.size} lineHeight={SIDEBAR_SIZE.lineHeight} top={top} left={sidebarLeft} width={px(14)} lines={["—"]} />
                <Lines font={FONTS.sans} size={sidebar.size} lineHeight={SIDEBAR_SIZE.lineHeight} top={top} left={sidebarLeft + px(16)} width={sidebarWidth - px(16)} lines={lines} />
              </React.Fragment>
            );
          })}
        </>
      ) : null}
      {sidebar.facts.length > 0 ? (
        <>
          <Lines font={FONTS.serif} size={px(15)} top={factsTop} left={sidebarLeft} width={sidebarWidth} lines={["En bref"]} />
          <Lines font={FONTS.text} size={sidebar.size} lineHeight={SIDEBAR_SIZE.lineHeight} top={factsTop + SIDEBAR_METRICS.headingHeight} left={sidebarLeft} width={sidebarWidth} lines={sidebar.facts} />
        </>
      ) : null}

      {energy.kind === "scales" ? (
        <>
          <Scale label="Classe énergie" value={energy.energyValue === null ? null : `${energy.energyValue} kWh/m²/an`} selected={energy.energyClass} colors={ENERGY_SCALE_COLORS} light={ENERGY_LETTER_LIGHT} left={SHEET_MARGIN} top={layout.bottomTop} />
          <Scale label="Classe climat (GES)" value={energy.climateValue === null ? null : `${energy.climateValue} kg CO₂/m²/an`} selected={energy.climateClass} colors={CLIMATE_SCALE_COLORS} light={CLIMATE_LETTER_LIGHT} left={px(278)} top={layout.bottomTop} />
        </>
      ) : null}
      <Lines
        font={FONTS.text}
        size={layout.descriptionSize}
        lineHeight={DPE_LINE_HEIGHT}
        top={layout.bottomTop + (energy.kind === "scales" ? DPE_SCALES_HEIGHT : 0)}
        left={SHEET_MARGIN}
        width={px(470)}
        lines={layout.energyLines}
      />

      <Lines font={FONTS.sans} weight={700} size={px(7.5)} letterSpacing={px(0.5)} top={layout.bottomTop} left={contactLeft} width={contactWidth} lines={["VOTRE CONTACT", "SILLAGE"]} />
      <Lines
        font={FONTS.serif}
        size={px(14)}
        lineHeight={1.15}
        top={layout.bottomTop + px(22)}
        left={contactLeft}
        width={contactWidth}
        lines={wrapPrintText("serif-regular", contact.name, px(14), contactWidth).slice(0, 2)}
      />
      {contactLines.map((line, index) => (
        <Lines
          key={line}
          font={FONTS.text}
          size={fitted(FONTS.text, 400, line, px(10), px(7), contactWidth)}
          top={layout.bottomTop + px(22) + (wrapPrintText("serif-regular", contact.name, px(14), contactWidth).length > 1 ? px(36) : px(20)) + index * px(14)}
          left={contactLeft}
          width={contactWidth}
          lines={[line]}
        />
      ))}
      <QrBlock modules={qrModules} caption={content.qrCaption} left={qrLeft} top={layout.bottomTop} size={qrSize} />
      <Footer text={content.footer} />
    </>
  );
};

const GalleryPage = ({ content, gallery, logo, qrModules }: CommercialSheetDocumentProps) => {
  const ctaTop = px(900);
  const lineSize = px(12.5);
  return (
    <>
      <InnerBand logo={logo} kicker="EN IMAGES" title={content.galleryTitle} />
      {gallery.map((photo, index) => (
        <Image key={index} src={photo.image} style={{ position: "absolute", left: photo.left, top: photo.top, width: photo.width, height: photo.height, objectFit: "cover" }} />
      ))}
      <View style={{ position: "absolute", left: SHEET_MARGIN, top: ctaTop, width: SHEET_CONTENT_WIDTH, height: px(160), backgroundColor: COLORS.sand }} />
      <Lines font={FONTS.serif} size={px(22)} top={ctaTop + px(24)} left={px(64)} width={px(500)} lines={["Envie de le voir ?"]} />
      <Lines font={FONTS.text} size={lineSize} lineHeight={1.5} top={ctaTop + px(62)} left={px(64)} width={px(500)} lines={wrapPrintText("text-regular", content.callToAction, lineSize, px(500))} />
      <QrBlock modules={qrModules} caption={content.qrCaption} left={px(616)} top={ctaTop + px(14)} size={px(114)} />
      <Footer text={content.footer} />
    </>
  );
};

const ContinuationPage = ({ content, layout, logo }: CommercialSheetDocumentProps) => {
  const size = DESCRIPTION_SIZE.max;
  return (
    <>
      <InnerBand logo={logo} kicker="LE BIEN (SUITE)" title={content.galleryTitle} />
      <Lines
        font={FONTS.text}
        size={size}
        lineHeight={1.5}
        top={px(120)}
        left={SHEET_MARGIN}
        width={SHEET_CONTENT_WIDTH}
        lines={wrapPrintText("text-regular", layout.overflowLines.join(" "), size, SHEET_CONTENT_WIDTH)}
      />
      <Footer text={content.footer} />
    </>
  );
};

export const CommercialSheetDocument = (props: CommercialSheetDocumentProps) => {
  registerPrintFonts();
  const { content, draftWatermark } = props;
  const pages = [
    <FrontPage key="front" {...props} />,
    props.layout.overflowLines.length > 0 ? <ContinuationPage key="more" {...props} /> : null,
    props.gallery.length > 0 ? <GalleryPage key="gallery" {...props} /> : null,
  ].filter(Boolean);
  return (
    <Document title={`${content.kicker} | ${content.title}`} author="Sillage Immo" language="fr-FR">
      {pages.map((page, index) => (
        <Page key={index} size="A4" style={{ backgroundColor: COLORS.white }}>
          {page}
          {draftWatermark ? <Watermark label={draftWatermark} /> : null}
        </Page>
      ))}
    </Document>
  );
};
