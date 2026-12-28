let pending;
export function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    let timer;
    const fail = () => { clearTimeout(timer); script.remove(); pending = null; reject(new Error('Payment checkout could not load. Please check your connection and try again.')); };
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'; script.async = true;
    script.onload = () => { clearTimeout(timer); if (window.Razorpay) resolve(window.Razorpay); else fail(); };
    script.onerror = fail;
    timer = setTimeout(fail, 20000);
    document.head.appendChild(script);
  });
  return pending;
}
