/**
 * Whether a chat message is about selling on ABU, as opposed to a shopper asking whether
 * something is sold here: "How do I sell on ABU?" is, "Do you sell solar lamps?" is not.
 * The assistant offers the seller hub only for the first kind.
 */
const SELLING =
  /\b(start selling|sell(?:ing)? on (?:abu|here|this)|i(?: want| would like|'d like| wanna) to sell|how (?:do|can|could) i (?:start )?sell|can i sell|sell my|open (?:a |my )?(?:store|shop|storefront)|create (?:a |my )?(?:store|shop|storefront)|my (?:store|shop|storefront|listings?)|become a (?:seller|vendor|merchant)|merchant hub|seller hub)\b/;

export function wantsToSell(message: string): boolean {
  return SELLING.test(message.toLowerCase().replace(/[’]/g, "'"));
}
