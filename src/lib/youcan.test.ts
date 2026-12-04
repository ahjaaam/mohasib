import { describe,expect,it } from "vitest";
import { createHmac } from "node:crypto";
import { normalizeYouCanOrder,validYouCanSignature,youCanPagination } from "./youcan";
const order={ id:"order-1",ref:"021",total:249.9,vat:0,currency:"MAD",status_object:{slug:"open"},payment:{status_object:{slug:"paid"},gateway_type_text:"Cash on Delivery"},shipping:{status_object:{slug:"unfulfilled"},price:10},customer:{id:"c",first_name:"Atlas",last_name:"Store",email:"atlas@example.com"},created_at:"2026-11-01T10:00:00Z",updated_at:"2026-11-02T10:00:00Z",variants:[{price:239.9,quantity:1,variant:{ sku:"SKU-1",product:{name:"Produit"}}}] };
describe("YouCan provider records",()=>{
 it("preserves a paid COD order as provider data without recording a bank payment",()=>{
  const row=normalizeYouCanOrder(order);expect(row).toMatchObject({total:249.9,currency:"MAD",payment_status:"paid",shipping_status:"unfulfilled",payment_method:"Cash on Delivery",customer_name:"Atlas Store",items:[{name:"Produit",unit_price:239.9}]});
  expect(row).not.toHaveProperty("received");expect(row).not.toHaveProperty("invoice_id");
 });
 it("keeps unknown statuses and missing amounts unknown rather than inventing paid/zero",()=>{
  const row=normalizeYouCanOrder({...order,payment:{},payment_status:1,shipping:{}});
  expect(row.payment_status).toBe("unknown");expect(row.shipping_amount).toBeNull();
 });
 it("keeps three-decimal currencies and discounts without guessing their units",()=>{
  const row=normalizeYouCanOrder({...order,currency:"KWD",total:1.234,discount:{type:"percentage",value:10},coupon:{code:"PROMO"}});
  expect(row.total).toBe(1.234);expect(row.discount).toMatchObject({value:10,amount:null});expect(row.coupon_code).toBe("PROMO");
 });
 it.each([{total:-1},{total:"wrong"},{currency:""},{created_at:"bad"},{id:"../private"}])("rejects malformed orders %j",patch=>{expect(()=>normalizeYouCanOrder({...order,...patch})).toThrow();});
 it("validates the signature over the exact raw bytes",()=>{
  const raw='{"event_name":"order.paid", "data":{"id":"a"}}',secret="test-secret",signature=createHmac("sha256",secret).update(raw).digest("hex");
  expect(validYouCanSignature(raw,signature,secret)).toBe(true);expect(validYouCanSignature(JSON.stringify(JSON.parse(raw)),signature,secret)).toBe(false);expect(validYouCanSignature(raw,signature,"other")).toBe(false);expect(validYouCanSignature(raw,null,secret)).toBe(false);
 });
 it("builds pagination from metadata without trusting next URLs",()=>{
  expect(youCanPagination({data:[order],meta:{pagination:{current_page:1,total_pages:3,links:{next:"https://evil.example"}}}},1).next).toBe(2);
  expect(()=>youCanPagination({data:[],meta:{pagination:{current_page:1,total_pages:3}}},1)).toThrow();
  expect(()=>youCanPagination({data:[order]},1)).toThrow();
 });
});
