// /api/toss/confirm — 토스페이먼츠 결제 승인 (MID dmensiadsq, /school 전용)
// 흐름: 결제창 성공 → /school/success?paymentKey&orderId&amount → 이 함수가 금액 검증 후 승인 호출
// 비밀키는 Vercel 환경변수 TOSS_SECRET_KEY(Sensitive)에서만 읽는다. 코드·저장소에 두지 않는다.

const PRODUCTS = {
  R1: { name: '포트폴리오 리뷰 · 기본', amount: 129000 },
  R2: { name: '포트폴리오 리뷰 · 재검토 포함', amount: 239000 },
  C1: { name: '8주 클래스 1기 · 창립가', amount: 390000, until: '2026-11-30T14:59:59Z' }, // 창립가 11/30 23:59 KST까지(11/8 연장, 페이지 버튼과 같은 기한)
  C0: { name: '8주 클래스 · 정가', amount: 399000 },
  D1: { name: '서류 첨삭', amount: 45000 }, // 12/9 D.17 요청 · 12/29 가격 내림 ₩50,000→₩45,000(VAT 포함)
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ ok: false, message: 'POST only' }); return; }

  const secret = process.env.TOSS_SECRET_KEY;
  if (!secret) { res.status(500).json({ ok: false, message: 'TOSS_SECRET_KEY not set' }); return; }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = {}; } }
  const { paymentKey, orderId, amount } = body || {};
  if (!paymentKey || !orderId || !amount) { res.status(400).json({ ok: false, message: 'missing fields' }); return; }

  // orderId = <코드>-<yyyymmddHHMMSS>-<rand>  예: R1-20261020053000-a1b2c3
  const code = String(orderId).split('-')[0];
  const product = PRODUCTS[code];
  if (!product) { res.status(400).json({ ok: false, message: 'unknown product' }); return; }
  if (product.until && Date.now() > Date.parse(product.until)) {
    res.status(400).json({ ok: false, message: '창립가 기간이 끝나 이번 결제는 진행되지 않았습니다. 페이지를 새로 열면 정가로 결제할 수 있습니다.' }); return;
  }
  if (Number(amount) !== product.amount) {
    res.status(400).json({ ok: false, message: 'amount mismatch' }); return;
  }

  const auth = Buffer.from(secret + ':').toString('base64');
  let r, data;
  try {
    r = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
      method: 'POST',
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentKey, orderId, amount: product.amount }),
    });
    data = await r.json();
  } catch (e) {
    res.status(502).json({ ok: false, message: 'toss unreachable' }); return;
  }
  if (!r.ok) { res.status(r.status).json({ ok: false, code: data.code, message: data.message }); return; }

  res.status(200).json({
    ok: true,
    orderId: data.orderId,
    orderName: data.orderName || product.name,
    amount: data.totalAmount,
    method: data.method,
    approvedAt: data.approvedAt,
    receiptUrl: data.receipt && data.receipt.url,
    test: /^test_/.test(secret),
  });
};
