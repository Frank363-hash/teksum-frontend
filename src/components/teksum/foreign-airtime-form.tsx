"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  ApiError,
  clearActionIdempotencyKey,
  type ForeignAirtimeCountry,
  type ForeignAirtimeOperator,
  type ForeignAirtimeProductType,
  type ForeignAirtimeQuote,
  type ForeignAirtimeVariation,
  formatNaira,
  getForeignAirtimeCountries,
  getForeignAirtimeOperators,
  getForeignAirtimeProductTypes,
  getForeignAirtimeQuote,
  getForeignAirtimeVariations,
  getOrCreateActionIdempotencyKey,
  getProfile,
  purchase,
  customerMessage,
} from "@/lib/teksum-api";

export function ForeignAirtimeForm() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [hasPin, setHasPin] = useState(false);
  const [email, setEmail] = useState("");
  const [countries, setCountries] = useState<ForeignAirtimeCountry[]>([]);
  const [productTypes, setProductTypes] = useState<ForeignAirtimeProductType[]>([]);
  const [operators, setOperators] = useState<ForeignAirtimeOperator[]>([]);
  const [variations, setVariations] = useState<ForeignAirtimeVariation[]>([]);
  const [countryCode, setCountryCode] = useState("");
  const [productTypeId, setProductTypeId] = useState("");
  const [operatorId, setOperatorId] = useState("");
  const [variationCode, setVariationCode] = useState("");
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [pin, setPin] = useState("");
  const [quote, setQuote] = useState<ForeignAirtimeQuote | null>(null);
  const [review, setReview] = useState(false);
  const [result, setResult] = useState<{ status: string; reference?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [message, setMessage] = useState("");

  const selectedVariation = useMemo(
    () => variations.find((item) => item.variation_code === variationCode),
    [variations, variationCode],
  );

  useEffect(() => {
    getProfile({ redirectOn401: false })
      .then((profile) => {
        setAuthenticated(true);
        setHasPin(Boolean(profile.hasTransactionPin));
        setEmail(profile.email || "");
      })
      .catch(() => setAuthenticated(false));
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    setLoadingOptions(true);
    getForeignAirtimeCountries()
      .then(({ countries: items }) => {
        setCountries(items);
        setCountryCode(items[0]?.code || "");
      })
      .catch((error) => setMessage(customerMessage(error, "International airtime destinations are unavailable right now.")))
      .finally(() => setLoadingOptions(false));
  }, [authenticated]);

  useEffect(() => {
    if (!countryCode) return;
    setProductTypes([]); setOperators([]); setVariations([]);
    setProductTypeId(""); setOperatorId(""); setVariationCode(""); setQuote(null); setReview(false);
    getForeignAirtimeProductTypes(countryCode)
      .then(({ productTypes: items }) => {
        setProductTypes(items);
        setProductTypeId(items[0]?.product_type_id || "");
      })
      .catch((error) => setMessage(customerMessage(error, "Product types could not be loaded.")));
  }, [countryCode]);

  useEffect(() => {
    if (!countryCode || !productTypeId) return;
    setOperators([]); setVariations([]); setOperatorId(""); setVariationCode(""); setQuote(null); setReview(false);
    getForeignAirtimeOperators(countryCode, productTypeId)
      .then(({ operators: items }) => {
        setOperators(items);
        setOperatorId(items[0]?.operator_id || "");
      })
      .catch((error) => setMessage(customerMessage(error, "Operators could not be loaded.")));
  }, [countryCode, productTypeId]);

  useEffect(() => {
    if (!operatorId || !productTypeId) return;
    setVariations([]); setVariationCode(""); setQuote(null); setReview(false);
    getForeignAirtimeVariations(operatorId, productTypeId)
      .then(({ variations: items }) => {
        setVariations(items);
        setVariationCode(items[0]?.variation_code || "");
      })
      .catch((error) => setMessage(customerMessage(error, "Available top-up options could not be loaded.")));
  }, [operatorId, productTypeId]);

  async function requestQuote() {
    setMessage(""); setQuote(null);
    const normalizedRecipient = recipient.replace(/\s+/g, "");
    if (!/^\+?\d{7,18}$/.test(normalizedRecipient)) return setMessage("Enter a valid international recipient number.");
    if (!email.trim()) return setMessage("Enter a valid email address.");
    if (!selectedVariation) return setMessage("Choose an available top-up option.");
    const amountValue = Number(amount);
    if (!selectedVariation.fixedPrice && (!Number.isFinite(amountValue) || amountValue <= 0)) return setMessage("Enter a valid amount in the destination currency.");
    setLoading(true);
    try {
      const response = await getForeignAirtimeQuote({
        countryCode, productTypeId, operatorId, variationCode,
        ...(!selectedVariation.fixedPrice ? { amount: amountValue } : {}),
      });
      setQuote(response.quote);
      setReview(true);
    } catch (error) {
      setMessage(customerMessage(error, "We couldn't calculate the current price. Please try again."));
    } finally { setLoading(false); }
  }

  async function confirmPurchase() {
    if (!/^\d{4}$/.test(pin)) return setMessage("Enter your 4-digit transaction PIN.");
    if (!quote || !selectedVariation) return;
    setLoading(true); setMessage("");
    try {
      const response = await purchase({
        category: "FOREIGN_AIRTIME",
        planId: variationCode,
        amount: Number(quote.destinationAmount),
        networkProvider: operatorId,
        phone: recipient.replace(/\s+/g, ""),
        txnPin: pin,
        serviceData: {
          billersCode: recipient.replace(/\s+/g, ""),
          operatorId,
          countryCode,
          productTypeId,
          email: email.trim(),
        },
      }, getOrCreateActionIdempotencyKey("purchase"));
      setResult(response);
      clearActionIdempotencyKey("purchase");
      setReview(false);
      setPin("");
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 425) clearActionIdempotencyKey("purchase");
      setMessage(customerMessage(error, "We couldn't complete this purchase right now. Please try again shortly."));
    } finally { setLoading(false); }
  }

  if (authenticated === null) return <Card className="w-full rounded-2xl"><CardContent className="p-7 text-sm text-muted-foreground">Loading your account…</CardContent></Card>;
  if (!authenticated) return <Card className="w-full rounded-2xl"><CardContent className="p-7"><h1 className="text-2xl font-black">Sign in to continue</h1><p className="mt-2 text-sm text-muted-foreground">Sign in to view international airtime destinations and current prices.</p><Link className="mt-5 inline-flex font-semibold text-emerald-600" href="/sign-in?redirect=%2Fdashboard%2Finternational-airtime">Sign in</Link></CardContent></Card>;
  if (result) return <Card className="w-full rounded-2xl"><CardContent className="space-y-3 p-7"><Badge>{result.status}</Badge><h2 className="text-2xl font-black">International airtime {result.status === "SUCCESS" ? "sent" : "request received"}</h2><p className="text-sm text-muted-foreground">{result.status === "PENDING" ? "Your transaction is being confirmed. Check Transactions for updates." : "You can view the transaction details in your history."}</p>{result.reference && <p className="text-sm">Reference: <strong>{result.reference}</strong></p>}<Button onClick={() => { setResult(null); setQuote(null); setRecipient(""); setAmount(""); }}>Make another purchase</Button></CardContent></Card>;

  return <Card className="w-full rounded-2xl"><CardHeader><CardTitle className="text-2xl font-black">International Airtime</CardTitle><p className="text-sm text-muted-foreground">Send airtime top-ups to supported international destinations. Available operators, top-up options and prices are verified before you confirm your purchase.</p></CardHeader><CardContent className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="space-y-2 text-sm font-medium">Country<select className="h-11 w-full rounded-md border bg-background px-3" value={countryCode} onChange={(event) => setCountryCode(event.target.value)} disabled={loadingOptions}><option value="">Select country</option>{countries.map((item) => <option key={item.code} value={item.code}>{item.name} ({item.currency})</option>)}</select></label>
      <label className="space-y-2 text-sm font-medium">Product type<select className="h-11 w-full rounded-md border bg-background px-3" value={productTypeId} onChange={(event) => setProductTypeId(event.target.value)}><option value="">Select product</option>{productTypes.map((item) => <option key={item.product_type_id} value={item.product_type_id}>{item.name}</option>)}</select></label>
      <label className="space-y-2 text-sm font-medium">Mobile operator<select className="h-11 w-full rounded-md border bg-background px-3" value={operatorId} onChange={(event) => setOperatorId(event.target.value)}><option value="">Select operator</option>{operators.map((item) => <option key={item.operator_id} value={item.operator_id}>{item.name}</option>)}</select></label>
      <label className="space-y-2 text-sm font-medium">Top-up option<select className="h-11 w-full rounded-md border bg-background px-3" value={variationCode} onChange={(event) => { setVariationCode(event.target.value); setQuote(null); setReview(false); }}><option value="">Select option</option>{variations.map((item) => <option key={item.variation_code} value={item.variation_code}>{item.name}</option>)}</select></label>
      {selectedVariation && !selectedVariation.fixedPrice && <label className="space-y-2 text-sm font-medium">Amount ({countries.find((item) => item.code === countryCode)?.currency || "local currency"})<Input type="number" min={selectedVariation.min_amount || "0.01"} max={selectedVariation.max_amount} step="any" value={amount} onChange={(event) => { setAmount(event.target.value); setQuote(null); setReview(false); }} placeholder="Enter amount" /></label>}
      <label className="space-y-2 text-sm font-medium">Recipient phone number<Input value={recipient} onChange={(event) => { setRecipient(event.target.value); setQuote(null); setReview(false); }} placeholder="Include country code" inputMode="tel" /></label>
      <label className="space-y-2 text-sm font-medium sm:col-span-2">Email address<Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Your email address" /></label>
    </div>
    {message && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{message}</p>}
    {!review ? <Button className="w-full" onClick={requestQuote} disabled={loading || !countries.length || !countryCode || !productTypeId || !operatorId || !variationCode}>{loading ? "Checking price…" : "Review purchase"}</Button> : quote && <div className="space-y-4 rounded-xl border bg-muted/30 p-4"><h3 className="font-bold">Review your purchase</h3><div className="space-y-2 text-sm"><div className="flex justify-between gap-4"><span>Destination amount</span><strong>{quote.destinationAmount} {quote.currency}</strong></div><div className="flex justify-between gap-4"><span>Provider cost</span><strong>{formatNaira(quote.providerCost)}</strong></div><div className="flex justify-between gap-4"><span>TEKSUM service charge</span><strong>{formatNaira(quote.serviceCharge)}</strong></div><div className="flex justify-between gap-4 border-t pt-3 text-base"><span>Total payable</span><strong>{formatNaira(quote.totalPayable)}</strong></div></div><label className="block space-y-2 text-sm font-medium">4-digit transaction PIN<Input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="••••" /></label>{!hasPin && <p className="text-sm text-destructive">Set a transaction PIN in Security before purchasing.</p>}<div className="flex flex-col gap-2 sm:flex-row"><Button variant="outline" className="flex-1" onClick={() => setReview(false)} disabled={loading}>Back</Button><Button className="flex-1" onClick={confirmPurchase} disabled={loading || !hasPin}>{loading ? "Processing…" : "Confirm and pay"}</Button></div></div>}
  </CardContent></Card>;
}
