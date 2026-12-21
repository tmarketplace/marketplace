export type Conversation = {
  id: string;
  listing_id: string;
  buyer_id: string;
  seller_id: string;
  buyer_last_read: string;
  seller_last_read: string;
  created_at: string;
  updated_at: string;
};

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
};

export type ChatListing = {
  id: string;
  title: string;
  price: number;
  image_path: string | null;
  image_paths?: string[] | null;
  user_id: string;
};

/** Which side of the conversation am I? */
export function mySide(conv: Conversation, userId: string): "buyer" | "seller" {
  return conv.buyer_id === userId ? "buyer" : "seller";
}

export function otherUserId(conv: Conversation, userId: string): string {
  return conv.buyer_id === userId ? conv.seller_id : conv.buyer_id;
}

export function myLastRead(conv: Conversation, userId: string): string {
  return mySide(conv, userId) === "buyer"
    ? conv.buyer_last_read
    : conv.seller_last_read;
}
