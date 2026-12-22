import assert from 'node:assert/strict';
import test from 'node:test';
import { categorizeProduct, suggestCategory } from '../src/lib/autoCategory.ts';

test('a clear product name lands in the section a shopper would look in', () => {
  const cases: Array<[string, string]> = [
    ['iPhone 13 Pro Max 128GB', 'Phones & Tablets'],
    ['200W Monocrystalline Solar Panel', 'Solar & Power'],
    ["Men's Leather Oxford Shoes", 'Fashion & Footwear'],
    ['18 inch Standing Fan', 'Appliances & Utensils'],
    ['5kg Rice', 'Groceries & Non-Perishables'],
    ['Rice Cooker 1.8L', 'Appliances & Utensils'],
    ['3-Seater Sofa', 'Home & Office Furniture'],
    ['Baby Diapers Size 3', 'Baby & Kids Toys'],
    ['Perfume 100ml', 'Beauty, Perfumes & Hygiene'],
    ['Cement 50kg', 'Power Tools & Safety Gear'],
    ['Toyota Corolla 2015', 'Vehicles & E-Bikes'],
    ['Exercise Book 80 pages', 'Books, Art & Stationery'],
    ['Samsung Galaxy A15', 'Phones & Tablets'],
    ['Tecno Spark 20 with charger', 'Phones & Tablets'],
    ['Bluetooth Speaker', 'Electronics & Audio'],
    ['Football Jersey', 'Sports Gears & Jerseys'],
    ['Bottled Water 1.5L', 'Groceries & Non-Perishables'],
    ['Safety Boots', 'Power Tools & Safety Gear'],
  ];

  for (const [title, expected] of cases) {
    assert.equal(categorizeProduct({ title }), expected, title);
  }
});

test('a vague name falls back to the description before giving up', () => {
  assert.equal(
    categorizeProduct({ title: 'Special Offer', description: 'Genuine leather handbag imported from Dubai' }),
    'Fashion & Footwear',
  );
  assert.equal(categorizeProduct({ title: 'Special Offer', description: 'Brand new 1.5HP split air conditioner' }), 'Appliances & Utensils');
});

test('whole words only, so a hidden fragment cannot file a product', () => {
  // "rice" inside "price", "pen" inside "pension": neither is a grocery or stationery item.
  const result = suggestCategory({ title: 'Best Price Deal', description: 'Ask about our pension plan' });
  assert.equal(result.category, 'Others');
  assert.equal(result.confidence, 0);
  assert.deepEqual(result.matchedTerms, []);

  assert.equal(categorizeProduct({ title: 'Blue Widget' }), 'Others');
  assert.equal(suggestCategory({ title: '' }).confidence, 0);
});

test('a real category chosen by the seller is never overridden', () => {
  assert.equal(categorizeProduct({ category: 'Home & Living', title: 'Solar Panel' }), 'Home & Living');
  assert.equal(categorizeProduct({ category: 'Home & Living', title: 'iPhone 13' }), 'Home & Living');
});

test('Others, blanks, aliases and unknown labels are resolved automatically', () => {
  assert.equal(categorizeProduct({ category: 'Others', title: 'Solar Panel' }), 'Solar & Power');
  assert.equal(categorizeProduct({ category: '', title: 'Bluetooth Speaker' }), 'Electronics & Audio');
  assert.equal(categorizeProduct({ category: 'Beauty & Health', title: 'Body lotion' }), 'Beauty, Perfumes & Hygiene');
  assert.equal(categorizeProduct({ category: 'Beauty & Health', title: 'Blue Widget' }), 'Beauty, Perfumes & Hygiene');
  assert.equal(categorizeProduct({ category: 'Not A Real Category', title: 'Blue Widget' }), 'Others');
  // A service trade is not a product shelf.
  assert.equal(categorizeProduct({ category: 'Blue Collar Services', title: 'Wireless Speaker' }), 'Electronics & Audio');
});

test('the suggestion explains itself and is more certain with a clear title', () => {
  const strong = suggestCategory({ title: 'Gas Cooker with Oven' });
  const weak = suggestCategory({ title: 'Item', description: 'fan' });

  assert.equal(strong.category, 'Appliances & Utensils');
  assert.ok(strong.confidence > weak.confidence);
  assert.ok(strong.confidence > 0.5);
  assert.ok(strong.matchedTerms.includes('cooker'));
  assert.equal(weak.category, 'Appliances & Utensils');
});

test('classification is deterministic for the same input', () => {
  const input = { title: 'Rechargeable Standing Fan', description: 'With solar charging port' };
  assert.equal(suggestCategory(input).category, suggestCategory(input).category);
});
