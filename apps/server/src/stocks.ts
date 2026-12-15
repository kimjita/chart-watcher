import type { Market, Stock } from "@stock/shared";

/** 실제 국내 상장 종목을 바탕으로 한 로컬 개발용 목록. */
// 상장주식수는 시가총액 시뮬레이션용 근사치이며 실제 발행·유통 주식 수와 다를 수 있다.
const STOCK_DATA: [string, string, Market, number][] = [
  ["005930", "삼성전자", "KOSPI", 5_919_637_922], ["000660", "SK하이닉스", "KOSPI", 728_002_365], ["373220", "LG에너지솔루션", "KOSPI", 234_000_000],
  ["207940", "삼성바이오로직스", "KOSPI", 71_174_000], ["005380", "현대차", "KOSPI", 211_531_506], ["000270", "기아", "KOSPI", 399_858_417],
  ["051910", "LG화학", "KOSPI", 70_592_343], ["006400", "삼성SDI", "KOSPI", 68_765_530], ["035420", "NAVER", "KOSPI", 160_784_508],
  ["035720", "카카오", "KOSPI", 443_292_713], ["005490", "POSCO홀딩스", "KOSPI", 82_462_864], ["105560", "KB금융", "KOSPI", 398_908_064],
  ["055550", "신한지주", "KOSPI", 508_784_869], ["003670", "포스코퓨처엠", "KOSPI", 77_463_220], ["068270", "셀트리온", "KOSPI", 217_980_707],
  ["012330", "현대모비스", "KOSPI", 92_995_094], ["028260", "삼성물산", "KOSPI", 185_591_670], ["066570", "LG전자", "KOSPI", 163_647_814],
  ["000810", "삼성화재", "KOSPI", 47_374_837], ["034730", "SK", "KOSPI", 73_198_329], ["028300", "HLB", "KOSDAQ", 131_000_000],
  ["005290", "동진쎄미켐", "KOSDAQ", 51_414_000], ["086900", "메디톡스", "KOSDAQ", 7_300_000], ["196170", "알테오젠", "KOSDAQ", 53_500_000],
  ["263750", "펄어비스", "KOSDAQ", 64_247_000], ["293490", "카카오게임즈", "KOSDAQ", 82_500_000], ["247540", "에코프로비엠", "KOSDAQ", 97_800_000],
  ["086520", "에코프로", "KOSDAQ", 133_000_000], ["041510", "에스엠", "KOSDAQ", 23_400_000], ["035900", "JYP Ent.", "KOSDAQ", 35_500_000],
  ["357780", "솔브레인", "KOSDAQ", 7_780_000], ["058470", "리노공업", "KOSDAQ", 15_200_000], ["112040", "위메이드", "KOSDAQ", 33_800_000],
  ["039200", "오스코텍", "KOSDAQ", 38_000_000], ["095340", "ISC", "KOSDAQ", 21_200_000], ["214150", "클래시스", "KOSDAQ", 64_000_000],
] ;

export const STOCKS: Stock[] = STOCK_DATA.map(([code, name, market]) => ({ code, name, market }));

export const SHARES_OUTSTANDING: Record<string, number> = Object.fromEntries(
  STOCK_DATA.map(([code, , , shares]) => [code, shares]),
);

const INITIALS = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
export function koreanInitials(value: string): string {
  return Array.from(value, (char) => {
    const code = char.charCodeAt(0) - 0xac00;
    return code >= 0 && code < 11172 ? INITIALS[Math.floor(code / 588)] : char;
  }).join("");
}

/** 이름·코드·초성이 검색어로 시작하는 종목을 먼저 보여 주고, 나머지는 stocks의 순서를 따른다. */
export function searchIn(stocks: readonly Stock[], query: string, limit = 20): Stock[] {
  const normalized = query.trim().toLocaleLowerCase("ko-KR");
  if (!normalized) return [];
  const starts: Stock[] = [];
  const contains: Stock[] = [];
  for (const stock of stocks) {
    const name = stock.name.toLocaleLowerCase("ko-KR");
    const keys = [stock.code.toLowerCase(), name, koreanInitials(name)];
    if (keys.some((key) => key.startsWith(normalized))) starts.push(stock);
    else if (keys.some((key) => key.includes(normalized))) contains.push(stock);
  }
  return [...starts, ...contains].slice(0, limit);
}

export const searchStocks = (query: string, limit = 20): Stock[] => searchIn(STOCKS, query, limit);
