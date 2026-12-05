// The seal: 常 ("always", from 常に) cut into a vermilion square, the same outline as the app's
// (apps/web/src/components/brand/seal.tsx). One SVG string, for the bot's pictures and its profile photo.

export const SEAL = "#ff5b2e"; // the app's --seal (accent1)
const GLYPH_TRANSFORM = "translate(500 500) scale(0.8280 -0.8280) translate(-504.0 -383.0)";
const GLYPH = "M916 604Q889 584 852.0 562.5Q815 541 783 527Q791 519 791 515Q778 500 756 495V446L757 417Q758 383 761 354Q756 345 723.0 334.0Q690 323 664 323H645V360H551V258H712L734 287Q738 292 744.5 300.0Q751 308 755.5 312.0Q760 316 764 316Q770 316 797.0 297.5Q824 279 848.0 258.5Q872 238 872 231Q860 215 833 210V78Q833 38 823.5 13.0Q814 -12 784.5 -27.5Q755 -43 698 -48Q696 -19 692.5 -1.0Q689 17 681 29Q663 55 615 64V77Q685 72 704 72Q714 72 718.0 76.5Q722 81 722 90V230H551V137Q554 20 558 -44Q551 -58 524.5 -73.0Q498 -88 461 -88Q447 -88 439.5 -82.0Q432 -76 432 -68Q439 19 441 124V230H278V148Q280 49 284 -9Q279 -21 247.5 -35.5Q216 -50 184 -50Q174 -50 168.5 -44.0Q163 -38 163 -30Q167 10 169 69V129Q169 245 158 312L287 258H441V360H355V340Q355 335 340.5 326.5Q326 318 304.0 311.5Q282 305 261 305Q251 305 246.5 311.0Q242 317 242 325Q245 350 246 375Q246 390 247 399V446Q247 532 238 592L361 540H635L658 568Q661 572 668.0 580.0Q675 588 679.5 592.0Q684 596 688 596Q694 596 722.5 576.5Q751 557 773 538Q776 550 785 595L792 628H202Q203 621 203 608Q203 565 187.5 533.0Q172 501 148 488Q132 478 113 478Q94 478 79.5 488.0Q65 498 58 517Q56 523 56 535Q56 555 68.0 571.0Q80 587 101 597Q129 613 149.0 646.5Q169 680 167 718L180 719Q193 688 199 656H441Q441 775 429 854Q577 823 577 809Q577 805 570 801L555 791V656H608Q626 700 639.5 753.0Q653 806 656 846Q810 793 810 780Q810 777 802 774L783 768Q721 711 636 656H786L814 688Q818 692 826.5 701.5Q835 711 840.5 715.5Q846 720 850 720Q856 720 881.5 697.0Q907 674 929.5 648.5Q952 623 952 616Q946 610 938.0 607.5Q930 605 916 604ZM276 680Q274 718 255.0 759.5Q236 801 210 829L219 835Q300 824 338.5 792.0Q377 760 377 723Q377 698 361.0 680.5Q345 663 321 663Q297 663 276 680ZM355 388H645V512H355Z";

/** The seal as an SVG document: `paper` is the colour the glyph is cut to (the page it sits on). */
export function sealSvg(size: number, paper = "#ffffff", radius = 90): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="${size}" height="${size}"><rect width="1000" height="1000" rx="${radius}" fill="${SEAL}"/><path transform="${GLYPH_TRANSFORM}" fill="${paper}" d="${GLYPH}"/></svg>`;
}

/** The profile photo: the seal full bleed (vermilion) with 常 cut to white at about 60 % of the side, so Telegram's
 *  circle crop never clips the glyph. */
export function avatarSvg(size: number): string {
  const scale = 0.6 / 0.828; // the app's icon draws the glyph at 0.828 of the side; here 0.6
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="${size}" height="${size}"><rect width="1000" height="1000" fill="${SEAL}"/><g transform="translate(500 500) scale(${scale.toFixed(4)}) translate(-500 -500)"><path transform="${GLYPH_TRANSFORM}" fill="#ffffff" d="${GLYPH}"/></g></svg>`;
}
