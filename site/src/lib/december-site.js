export const ZALO_URL = 'https://zalo.me/0902898726';
export const ZALO_LABEL = 'Nhắn Zalo TodayTourist 0902 898 726';
export const HOTLINE_URL = 'tel:0913787647';
export const HOTLINE_LABEL = 'Hotline: 0913 787 647';
export const LEGAL_NAME = 'CÔNG TY TNHH DU LỊCH NGÀY HÔM NAY';
export const TAX_ID = '3603906706';
export const OFFICE_ADDRESS = 'Số 80 Đặng Nguyên, KP29, Phường Long Bình, TP. Đồng Nai';
export const OFFICIAL_EMAIL = 'info@todaytourist.com';
export const REPRESENTATIVE = 'Lê Thanh Sang';
export const CHARTER_CAPITAL = 10_000_000_000;
export const DOMESTIC_LICENSE = {
  name: 'Giấy phép kinh doanh dịch vụ lữ hành nội địa',
  number: '75-0052/2024/SVHTTDL-GP LHNĐ',
  issuer: 'Sở VH-TT&DL tỉnh Đồng Nai',
  issued: '2024-05-13',
};
export const LEGAL_PAGES = ['dieu-khoan', 'chinh-sach-dat-coc-doi-huy-hoan-tien'];

const ORG_ID = 'https://todaytourist.com/#travelagency';

export function agencyDetails(agency) {
  const { priceRange, ...existing } = agency;
  return {
    ...existing,
    legalName: LEGAL_NAME,
    taxID: TAX_ID,
    email: OFFICIAL_EMAIL,
    employee: {
      '@type': 'Person',
      name: REPRESENTATIVE,
      jobTitle: 'Giám đốc, người đại diện theo pháp luật',
    },
    hasCertification: {
      '@type': 'Certification',
      name: DOMESTIC_LICENSE.name,
      certificationIdentification: DOMESTIC_LICENSE.number,
      datePublished: DOMESTIC_LICENSE.issued,
      issuedBy: { '@type': 'Organization', name: DOMESTIC_LICENSE.issuer },
    },
    additionalProperty: [{
      '@type': 'PropertyValue',
      name: 'Vốn điều lệ',
      value: CHARTER_CAPITAL,
      unitText: 'VND',
    }],
    foundingDate: '2023-03-24',
    telephone: '+84902898726',
    logo: { '@type': 'ImageObject', url: 'https://todaytourist.com/content/vi/images/logo.webp' },
    image: 'https://todaytourist.com/content/vi/images/tt-20261214-gioi-thieu-todaytourist.jpg',
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Số 80 Đặng Nguyên, KP29, Phường Long Bình',
      addressLocality: 'TP. Đồng Nai',
      addressCountry: 'VN',
    },
    sameAs: [...new Set([...(Array.isArray(agency.sameAs) ? agency.sameAs : []), ZALO_URL])],
    contactPoint: {
      '@type': 'ContactPoint',
      name: ZALO_LABEL,
      contactType: 'sales',
      email: OFFICIAL_EMAIL,
      telephone: '+84902898726',
      url: ZALO_URL,
      availableLanguage: 'vi',
    },
  };
}

export function pageDetails({ canonical, title, description, webSite, breadcrumb, image, firstNode }) {
  return {
    '@type': 'WebPage',
    '@id': canonical + '#webpage',
    url: canonical,
    name: title,
    description,
    inLanguage: 'vi-VN',
    isPartOf: { '@id': webSite['@id'] },
    publisher: { '@id': ORG_ID },
    ...(breadcrumb?.['@id'] ? { breadcrumb: { '@id': breadcrumb['@id'] } } : {}),
    ...(firstNode?.['@id'] ? { mainEntity: { '@id': firstNode['@id'] } } : {}),
    ...(image ? { primaryImageOfPage: { '@type': 'ImageObject', contentUrl: image, url: image } } : {}),
  };
}

export function tourDetails(product, terms, packagePrices) {
  const { additionalType, offers, ...base } = product;
  const trip = {
    '@type': 'TouristTrip',
    '@id': product.url + '#trip',
    url: product.url,
    name: product.name,
    description: product.description,
    image: product.image,
    provider: { '@id': ORG_ID },
  };
  if (!offers?.price || !/^\d+$/.test(String(offers.price)) || !product.image?.length) {
    return [trip];
  }
  const { availability, ...confirmedOffer } = offers;
  const offerId = product.url + '#offer';
  const startingPrice = Number(confirmedOffer.price);
  const hasPackagePrices = Array.isArray(packagePrices) && packagePrices.length === 3
    && packagePrices[0] === startingPrice
    && packagePrices.every(price => Number.isSafeInteger(price) && price >= startingPrice);
  const tripOffers = hasPackagePrices
    ? {
        '@type': 'AggregateOffer',
        priceCurrency: 'VND',
        lowPrice: startingPrice,
        highPrice: Math.max(...packagePrices),
        offerCount: packagePrices.length,
        url: product.url,
        description: 'Giá người lớn mỗi khách cho Gói 1–3, chưa bao gồm vé máy bay hoặc vé tàu hỏa.',
      }
    : { '@id': offerId };
  return [
    { ...base, offers: { ...confirmedOffer, '@id': offerId, priceCurrency: 'VND', ...(terms ? { description: terms } : {}) } },
    { ...trip, offers: tripOffers },
  ];
}
