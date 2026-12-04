export type GoogleBusinessStatus = { configured: boolean; connectionId: string | null };

export type GoogleBusinessAccount = { name: string; accountName: string };

export type GoogleBusinessLocation = {
  name: string;
  title: string;
  storefrontAddress?: { addressLines?: string[]; locality?: string };
  phoneNumbers?: { primaryPhone?: string; additionalPhones?: string[] };
  websiteUri?: string;
  profile?: { description?: string };
};

export type GoogleBusinessReviewReply = {
  comment: string;
  reviewReplyState?: "PENDING" | "APPROVED" | "REJECTED";
};

export type GoogleBusinessReview = {
  reviewId: string;
  reviewer?: { displayName?: string };
  starRating: string;
  comment?: string;
  createTime?: string;
  reviewReply?: GoogleBusinessReviewReply;
};

export type GoogleBusinessReviews = {
  reviews?: GoogleBusinessReview[];
  averageRating?: number;
  totalReviewCount?: number;
  nextPageToken?: string;
};

export const GOOGLE_BUSINESS_REPLY_BYTES = 4096;
