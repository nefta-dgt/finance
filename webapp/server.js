const fs = require('fs');
const path = require('path');
const express = require('express');
const { Pool } = require('pg');

// Prefer real environment variables (set via Coolify/Docker). Fall back to
// reading a local ../.env file for convenience when running on a dev machine.
const env = { ...process.env };
if (!env.DB_HOST) {
  const envPath = path.join(__dirname, '..', '.env');
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    envContent.split(/\r?\n/).forEach(line => {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (m) {
        let val = m[2].trim();
        if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
        if (!env[m[1]]) env[m[1]] = val;
      }
    });
  }
}

const pool = new Pool({
  host: env.DB_HOST,
  port: parseInt(env.DB_PORT, 10),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  ssl: env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  // Locally the tables live in the `finance` schema of company_staging; on
  // Coolify they live in `public` of a database named finance. Try both.
  options: `-c search_path=${env.DB_SCHEMA || 'finance'},public`,
});

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

// Diagnostics: which database/schema the app is actually connected to
app.get('/api/health', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT current_database() AS database,
              current_setting('search_path') AS search_path,
              to_regclass('sales_invoice') IS NOT NULL AS has_sales_invoice,
              (SELECT array_agg(nspname ORDER BY nspname) FROM pg_namespace
                WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema') AS schemas`
    );
    res.json({ ok: true, host: env.DB_HOST, ...result.rows[0] });
  } catch (err) {
    res.status(500).json({ ok: false, host: env.DB_HOST, database: env.DB_NAME, error: err.message });
  }
});

// List all distinct customers (from sales_invoice.customer) for the dropdown
app.get('/api/customers', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT DISTINCT customer FROM sales_invoice
       WHERE customer IS NOT NULL AND customer != ''
       ORDER BY customer`
    );
    res.json(result.rows.map(r => r.customer));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// List invoices for a customer with computed balance
app.get('/api/customers/:customer/invoices', async (req, res) => {
  try {
    const { customer } = req.params;
    const result = await pool.query(
      `SELECT
         si.si_no,
         si.date,
         si.customer,
         si.owner,
         si.pic,
         si.location,
         si.rc_type,
         si.status AS invoice_status,
         COALESCE(inv.amount, 0) AS invoice_amount,
         COALESCE(pay.amount, 0) AS payment_amount,
         COALESCE(exp.amount, 0) AS expense_amount,
         (COALESCE(inv.amount, 0) - COALESCE(pay.amount, 0) - COALESCE(exp.amount, 0)) AS balance
       FROM sales_invoice si
       LEFT JOIN (
         SELECT si_no, SUM(amount) AS amount FROM sales_invoice_detail GROUP BY si_no
       ) inv ON inv.si_no = si.si_no
       LEFT JOIN (
         SELECT si_no, SUM(amount) AS amount FROM sales_payment GROUP BY si_no
       ) pay ON pay.si_no = si.si_no
       LEFT JOIN (
         SELECT ref_id, SUM(amount) AS amount FROM expenses_detail GROUP BY ref_id
       ) exp ON exp.ref_id = si.si_no
       WHERE si.customer = $1
       ORDER BY si.date DESC NULLS LAST, si.si_no DESC`,
      [customer]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Detail breakdown for a single invoice
app.get('/api/invoices/:si_no', async (req, res) => {
  try {
    const { si_no } = req.params;

    const headerRes = await pool.query(
      `SELECT * FROM sales_invoice WHERE si_no = $1`, [si_no]
    );
    if (headerRes.rows.length === 0) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const detailRes = await pool.query(
      `SELECT sid_id, type, object, amount, remarks
       FROM sales_invoice_detail WHERE si_no = $1 ORDER BY sid_id`,
      [si_no]
    );

    const paymentRes = await pool.query(
      `SELECT sp_no, created_at, "user", type, cj_no, amount, remarks
       FROM sales_payment WHERE si_no = $1 ORDER BY created_at`,
      [si_no]
    );

    const expenseRes = await pool.query(
      `SELECT ed.exd_id, ed.ex_id, ed.date, ed.category, ed.amount, ed.object, ed.remarks,
              e.account, e.submitted_by
       FROM expenses_detail ed
       LEFT JOIN expenses e ON e.ex_id = ed.ex_id
       WHERE ed.ref_id = $1 ORDER BY ed.date`,
      [si_no]
    );

    const invoiceAmount = detailRes.rows.reduce((s, r) => s + parseFloat(r.amount || 0), 0);
    const paymentAmount = paymentRes.rows.reduce((s, r) => s + parseFloat(r.amount || 0), 0);
    const expenseAmount = expenseRes.rows.reduce((s, r) => s + parseFloat(r.amount || 0), 0);
    const balance = invoiceAmount - paymentAmount - expenseAmount;

    res.json({
      header: headerRes.rows[0],
      details: detailRes.rows,
      payments: paymentRes.rows,
      expenses: expenseRes.rows,
      summary: {
        invoice_amount: invoiceAmount,
        payment_amount: paymentAmount,
        expense_amount: expenseAmount,
        balance,
        is_paid_off: balance === 0,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Invoice payment tracker running at http://localhost:${PORT}`);
});
