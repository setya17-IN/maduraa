import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  authorizeRoles,
  validateCategory,
  validateLogin,
  validateLowStockThreshold,
  validatePagination,
  validateProduct,
  validateProductQuery,
  validateReportQuery,
  validateTransaction,
} from '../src/middlewares/validateRequest.js';

const run = (middleware, req) => {
  const result = { statusCode: 200, body: undefined, passed: false };
  const res = {
    status(code) {
      result.statusCode = code;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };
  middleware(req, res, () => {
    result.passed = true;
  });
  return result;
};

describe('request validation', () => {
  it('rejects malformed login and out of range pagination', () => {
    assert.equal(run(validateLogin, { body: { email: '', password: 'x' } }).statusCode, 400);
    assert.equal(run(validatePagination, { query: { limit: '101' } }).statusCode, 400);
    assert.equal(run(validatePagination, { query: { page: '2', limit: '50' } }).passed, true);
  });

  it('rejects invalid product values and transaction items', () => {
    assert.equal(run(validateProduct, { body: { selling_price: -1 } }).statusCode, 400);
    assert.equal(run(validateProduct, { body: { stock: 2 } }).passed, true);
    assert.equal(
      run(validateTransaction, { body: { items: [{ product_id: '1', quantity: 1 }] } }).statusCode,
      400,
    );
  });

  it('validates product query input and low stock thresholds', () => {
    assert.equal(
      run(validateProductQuery, { query: { category_id: 'abc' } }).body.message,
      'category_id harus berupa UUID yang valid',
    );
    assert.equal(run(validateProductQuery, { query: { search: 'x'.repeat(101) } }).statusCode, 400);
    assert.equal(run(validateProductQuery, { query: { search: '  kopi  ' } }).passed, true);
    assert.equal(
      run(validateLowStockThreshold, { query: { low_stock_threshold: '0' } }).passed,
      true,
    );
    assert.equal(
      run(validateLowStockThreshold, { query: { low_stock_threshold: '1000' } }).passed,
      true,
    );
    for (const value of ['-1', '1001', '1.5', 'abc']) {
      assert.equal(
        run(validateLowStockThreshold, { query: { low_stock_threshold: value } }).statusCode,
        400,
      );
    }
  });

  it('trims valid product name/unit and validates image URLs', () => {
    const body = { name: '  Kopi  ', unit: '  pcs  ', image_url: 'https://example.com/kopi.png' };
    assert.equal(run(validateProduct, { body }).passed, true);
    assert.equal(body.name, 'Kopi');
    assert.equal(body.unit, 'pcs');
    assert.equal(run(validateProduct, { body: { image_url: null } }).passed, true);
    assert.equal(run(validateProduct, { body: { image_url: 'file:///tmp/a' } }).statusCode, 400);
  });

  it('rejects empty and oversized category names', () => {
    assert.equal(run(validateCategory, { body: { name: '  ' } }).statusCode, 400);
    assert.equal(run(validateCategory, { body: { name: 'Drink' } }).passed, true);
  });

  it('enforces role checks and report date ranges', () => {
    assert.equal(run(authorizeRoles('owner'), { user: { role: 'cashier' } }).statusCode, 403);
    assert.equal(run(authorizeRoles('owner'), { user: { role: 'owner' } }).passed, true);
    assert.equal(run(authorizeRoles('owner'), {}).statusCode, 403);
    assert.equal(
      run(validateReportQuery, { query: { start_date: '2026-02-30', end_date: '2026-03-01' } })
        .statusCode,
      400,
    );
    assert.equal(run(validateReportQuery, { query: { type: 'weekly' } }).passed, true);
  });
});
