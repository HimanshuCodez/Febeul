import PDFDocument from 'pdfkit';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { getOrderGiftWrap } from '../../shared/giftWrap.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const roundToNearestRupee = (value) => Math.round(Number(value) || 0);

const buildInvoicePDF = (order, res) => {
    // Standard A4 size
    const doc = new PDFDocument({ size: 'A4', margin: 30 });
    const filename = `Invoice_${order._id}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    doc.pipe(res);

    doc.on('error', (err) => {
        console.error('PDF stream error:', err);
        if (!res.headersSent) {
            res.status(500).json({ success: false, message: 'PDF stream error' });
        }
        doc.end();
    });

    try {
        // Color Palette
        const primaryColor = '#333333';
        const secondaryColor = '#666666';
        const borderColor = '#CCCCCC';
        const tableHeaderBg = '#F5F5F5';

        // 
        // TOP HEADER: LOGO & TITLE
        // 
        
        // Logo
        try {
            const logoPath = path.resolve(__dirname, '../../frontend/public/invoice.jpeg');
            doc.image(logoPath, 30, 30, { width: 80 });
        } catch (imgError) {
            doc.fillColor(primaryColor).fontSize(20).font('Helvetica-Bold').text('FEBEUL', 30, 35);
        }

        doc.fillColor(primaryColor)
           .fontSize(16)
           .font('Helvetica-Bold')
           .text('Tax Invoice/Bill of Supply/Cash Memo', 150, 35, { align: 'right' });
        
        doc.fontSize(8)
           .font('Helvetica')
           .text('(Original for Recipient)', 150, 55, { align: 'right' });

        doc.moveDown(1);
        const headerBottom = doc.y;

        // 
        // COMPANY & INVOICE DETAILS
        // 
        
        const colWidth = (doc.page.width - 60) / 2;

        // Left: Sold By
        doc.fillColor(primaryColor).fontSize(9).font('Helvetica-Bold').text('Sold By:', 30, headerBottom);
        doc.font('Helvetica').fontSize(8).fillColor(secondaryColor);
        doc.text('FEBEUL', 30, doc.y + 1);
        doc.text('H. no 89, Blk-D1 Bhalswa Resettlement Colony,', 30, doc.y + 1);
        doc.text('New Swaroop Nagar, Near Govt. Dispensary, Delhi - 110042', 30, doc.y + 1);
        doc.text('GSTIN: 07BGQPY8326L1ZC', 30, doc.y + 1);
        doc.text('PAN: BGQPY8326L', 30, doc.y + 1);

        // Right: Invoice Details
        const rightColX = 30 + colWidth;
        doc.fillColor(primaryColor).fontSize(9).font('Helvetica-Bold').text('Invoice Details:', rightColX, headerBottom);
        doc.font('Helvetica').fontSize(8).fillColor(secondaryColor);
        
        const invoiceDate = new Date(order.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        const sequentialInvoice = order.invoiceNumber ? order.invoiceNumber.toString().padStart(4, '0') : order._id.toString().slice(-8).toUpperCase();

        const drawInfoRow = (label, value, y) => {
            doc.font('Helvetica-Bold').fillColor(primaryColor).text(label, rightColX, y);
            doc.font('Helvetica').fillColor(secondaryColor).text(value, rightColX + 80, y);
        };

        drawInfoRow('Invoice No:', `#INV-${sequentialInvoice}`, headerBottom + 10);
        drawInfoRow('Invoice Date:', invoiceDate, doc.y + 1);
        drawInfoRow('Order ID:', `#${order._id.toString().toUpperCase()}`, doc.y + 1);
        drawInfoRow('Order Date:', invoiceDate, doc.y + 1);
        drawInfoRow('Payment Method:', order.paymentMethod, doc.y + 1);

        const razorpayReferenceId = order.razorpayPaymentId || order.paymentDetails?.razorpay_payment_id;
        if (order.paymentMethod === 'Razorpay' && razorpayReferenceId) {
            drawInfoRow('Razorpay Ref:', razorpayReferenceId, doc.y + 1);
        }
        if (order.paymentMethod === 'Razorpay' && order.bankRRN) {
            drawInfoRow('Bank RRN:', order.bankRRN, doc.y + 1);
        }

        doc.moveDown(1);
        const addressY = doc.y;

        // 
        // BILLING & SHIPPING ADDRESSES
        // 
        
        doc.strokeColor(borderColor).lineWidth(0.5).moveTo(30, addressY).lineTo(doc.page.width - 30, addressY).stroke();
        doc.moveDown(0.3);

        const currentAddressY = doc.y;
        
        // Billing
        doc.fillColor(primaryColor).fontSize(9).font('Helvetica-Bold').text('Billing Address:', 30, currentAddressY);
        doc.font('Helvetica').fontSize(8).fillColor(secondaryColor);
        doc.text(order.address.name, 30, doc.y + 1);

        // Luxe Member Tag
        if (order.isLuxeMemberAtTimeOfOrder || order.userId?.isLuxeMember) {
            const tagX = 30;
            const tagY = doc.y + 1;
            doc.save();
            doc.fillColor('#FFF8E1').rect(tagX, tagY, 70, 10).fill();
            doc.fillColor('#FF8F00').fontSize(7).font('Helvetica-Bold').text('LUXE MEMBER', tagX + 6, tagY + 2);
            doc.restore();
            doc.moveDown(1.2);
        }

        doc.text(`${order.address.address}${order.address.locality ? `, ${order.address.locality}` : ''}`, 30, doc.y + 1, { width: colWidth - 20 });
        if (order.address.landmark) doc.text(`Landmark: ${order.address.landmark}`, 30, doc.y + 1);
        doc.text(`${order.address.city}, ${order.address.state} - ${order.address.zip}`, 30, doc.y + 1);
        doc.text(`${order.address.country || 'India'}`, 30, doc.y + 1);
        doc.text(`Phone: ${order.address.phone}${order.address.alternatePhone ? `, ${order.address.alternatePhone}` : ''}`, 30, doc.y + 1);

        // Shipping
        doc.fillColor(primaryColor).fontSize(9).font('Helvetica-Bold').text('Shipping Address:', rightColX, currentAddressY);
        doc.font('Helvetica').fontSize(8).fillColor(secondaryColor);
        doc.text(order.address.name, rightColX, doc.y + 1);
        doc.text(`${order.address.address}${order.address.locality ? `, ${order.address.locality}` : ''}`, rightColX, doc.y + 1, { width: colWidth - 20 });
        if (order.address.landmark) doc.text(`Landmark: ${order.address.landmark}`, rightColX, doc.y + 1);
        doc.text(`${order.address.city}, ${order.address.state} - ${order.address.zip}`, rightColX, doc.y + 1);
        doc.text(`${order.address.country || 'India'}`, rightColX, doc.y + 1);
        doc.text(`Phone: ${order.address.phone}${order.address.alternatePhone ? `, ${order.address.alternatePhone}` : ''}`, rightColX, doc.y + 1);
        
        // Weekend Deliveries
        if (order.address.saturdayDelivery !== undefined || order.address.sundayDelivery !== undefined) {
            doc.moveDown(0.3);
            doc.fontSize(7).font('Helvetica-Bold').fillColor(primaryColor).text('Weekend Deliveries:', rightColX);
            doc.font('Helvetica').fillColor(secondaryColor);
            const sat = order.address.saturdayDelivery ? 'YES' : 'NO';
            const sun = order.address.sundayDelivery ? 'YES' : 'NO';
            doc.text(`Sat: ${sat}, Sun: ${sun}`, rightColX, doc.y + 1);
        }

        doc.moveDown(1.2);

        // 
        // ITEMS TABLE
        // 
        
        const tableTop = doc.y;
        const slCol = 30;
        const descCol = 60;
        const priceCol = 330;
        const qtyCol = 400;
        const taxCol = 440;
        const totalCol = 505;

        // Header
        doc.fillColor(tableHeaderBg).rect(30, tableTop, doc.page.width - 60, 20).fill();
        doc.fillColor(primaryColor).fontSize(8).font('Helvetica-Bold');
        doc.text('Sl.', slCol + 5, tableTop + 6);
        doc.text('Description', descCol, tableTop + 6);
        doc.text('Unit Price', priceCol, tableTop + 6, { width: 65, align: 'right' });
        doc.text('Qty', qtyCol, tableTop + 6, { width: 35, align: 'center' });
        doc.text('Taxable', taxCol, tableTop + 6, { width: 60, align: 'right' });
        doc.text('Total', totalCol, tableTop + 6, { width: 60, align: 'right' });

        let currentY = tableTop + 20;

        // Rows
        order.items.forEach((item, index) => {
            // Calculate item row height
            doc.font('Helvetica').fontSize(8);
            const nameHeight = doc.heightOfString(item.name, { width: priceCol - descCol - 10 });
            let skuHeight = 0;
            if (item.sku) {
                doc.fontSize(7);
                skuHeight = doc.heightOfString(`SKU: ${item.sku}`, { width: priceCol - descCol - 10 }) + 2;
            }
            
            let hsnHeight = 0;
            if (item.hsn) {
                doc.fontSize(7);
                hsnHeight = doc.heightOfString(`HSN: ${item.hsn}`, { width: priceCol - descCol - 10 }) + 2;
            }

            const totalItemContentHeight = nameHeight + skuHeight + hsnHeight + 15;
            const rowHeight = Math.max(totalItemContentHeight, 30);

            // Draw border
            doc.strokeColor(borderColor).lineWidth(0.5)
               .moveTo(30, currentY).lineTo(doc.page.width - 30, currentY).stroke();

            // 1. SL No
            doc.font('Helvetica').fontSize(8).fillColor(primaryColor);
            doc.text((index + 1).toString(), slCol + 5, currentY + 7);

            // 2. Description column (Name, SKU)
            doc.text(item.name, descCol, currentY + 7, { width: priceCol - descCol - 10 });
            
            if (item.sku) {
                doc.fontSize(7).fillColor(secondaryColor).text(`SKU: ${item.sku}`, descCol, doc.y + 1);
            }
            if (item.hsn) {
                doc.fontSize(7).fillColor(secondaryColor).text(`HSN: ${item.hsn}`, descCol, doc.y + 1);
            }

            // 3. Other columns (Unit Price, Qty, Taxable, Total)
            const unitPrice = item.price || 0;
            const grossTotal = unitPrice * item.quantity;
            const itemDiscount = item.discountAmount || 0;
            const netTotal = grossTotal - itemDiscount;
            const taxable = netTotal / 1.05;

            doc.fontSize(8).fillColor(primaryColor);
            doc.text(`INR ${unitPrice.toFixed(2)}`, priceCol, currentY + 7, { width: 65, align: 'right' });
            doc.text(`${item.quantity} pcs`, qtyCol, currentY + 7, { width: 35, align: 'center' });
            doc.text(`INR ${taxable.toFixed(2)}`, taxCol, currentY + 7, { width: 60, align: 'right' });
            doc.text(`INR ${netTotal.toFixed(2)}`, totalCol, currentY + 7, { width: 60, align: 'right' });

            currentY += rowHeight;
        });

        // Table Bottom Border
        doc.strokeColor(borderColor).lineWidth(0.5).moveTo(30, currentY).lineTo(doc.page.width - 30, currentY).stroke();

        // 
        // TOTALS SECTION
        // 
        
        const giftWrap = getOrderGiftWrap(order);
        let totalsY = currentY + 8;
        // Keep the totals and the personal message clear of the fixed footer.
        if (totalsY + 230 > doc.page.height - 120) { doc.addPage(); totalsY = 30; }
        const totalsLabelX = 340;
        const totalsValX = 455;
        let giftDetailsEndY = totalsY;
        if (giftWrap) {
            doc.font('Helvetica-Bold').fontSize(9).fillColor(primaryColor).text('Gift Wrap', 30, totalsY, { width: 280 });
            doc.font('Helvetica').fontSize(8).text(`Style: ${giftWrap.name}`, 30, doc.y + 4, { width: 280 });
            if (giftWrap.message) {
                doc.font('Helvetica-Bold').text('Gift message:', 30, doc.y + 7, { width: 280 });
                doc.font('Helvetica').text(giftWrap.message, 30, doc.y + 3, { width: 280 });
            }
            giftDetailsEndY = doc.y;
        }

        const addTotalRow = (label, value, isBold = false) => {
            doc.font(isBold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(primaryColor);
            const startY = doc.y;
            doc.text(label, totalsLabelX, startY, { width: 105, align: 'right' });
            const labelEndY = doc.y;
            doc.text(value, totalsValX, startY, { width: 110, align: 'right' });
            doc.y = Math.max(labelEndY, doc.y) + 4;
        };

        doc.y = totalsY;
        const subtotal = order.items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
        
        addTotalRow('Gross Amount:', `INR ${subtotal.toFixed(2)}`);

        if (order.couponDiscount > 0) {
            addTotalRow('Discount:', `- INR ${order.couponDiscount.toFixed(2)}`);
            if (order.couponOfferType && order.couponOfferType !== 'none') {
                const offerLabel = order.couponOfferType === 'prepaid' ? '(Prepaid Offer)' : '(COD Offer)';
                doc.fontSize(7).font('Helvetica-Bold').fillColor('#155724').text(offerLabel, totalsLabelX, doc.y, { width: 105, align: 'right' });
                doc.moveDown(0.2);
            }
        }

        // Calculate Taxation based on discounted amount
        const discountedAmount = subtotal - (order.couponDiscount || 0);
        
        // Use stored GST values if they exist, otherwise calculate based on 5%
        const finalTaxableValue = order.taxableValue || (discountedAmount / 1.05);
        const totalTax = discountedAmount - finalTaxableValue;
        
        addTotalRow('Taxable Value:', `INR ${finalTaxableValue.toFixed(2)}`);

        const isDelhi = order.address.state && order.address.state.toLowerCase() === 'delhi';
        const addExactTaxRow = (label, rawValue) => {
            addTotalRow(label, `INR ${rawValue.toFixed(2)}`);
        };
        
        if (isDelhi) {
            // Intra-state (Delhi to Delhi): CGST + SGST
            const splitTax = totalTax / 2;
            addExactTaxRow('CGST (2.5%):', splitTax);
            addExactTaxRow('SGST (2.5%):', splitTax);
        } else {
            // Inter-state: IGST
            addExactTaxRow('IGST (5%):', totalTax);
        }

        // Subtotal row (Placed below taxation as requested)
        addTotalRow('Subtotal:', `INR ${discountedAmount.toFixed(2)}`);
        if (giftWrap) addTotalRow('Gift Wrap:', giftWrap.price > 0 ? `INR ${giftWrap.price.toFixed(2)}` : giftWrap.priceLabel);
        
        addTotalRow('Shipping Charges:', order.shippingCharge > 0 ? `INR ${order.shippingCharge.toFixed(2)}` : 'FREE');
        if (order.codCharge > 0) addTotalRow('COD Charges:', `INR ${order.codCharge.toFixed(2)}`);
        
        doc.y = Math.max(doc.y, giftDetailsEndY);

        doc.moveDown(0.3);
        doc.strokeColor(primaryColor).lineWidth(1).moveTo(totalsLabelX + 20, doc.y).lineTo(doc.page.width - 30, doc.y).stroke();
        doc.moveDown(0.3);
        
        doc.fontSize(11).font('Helvetica-Bold');
        const grandTotalY = doc.y;
        doc.text('Grand Total:', totalsLabelX, grandTotalY, { width: 105, align: 'right' });
        doc.text(`INR ${order.orderTotal.toFixed(2)}`, totalsValX, grandTotalY, { width: 110, align: 'right' });

        // 
        // TERMS & FOOTER
        // 
        
        const footerY = doc.page.height - 105;
        
        doc.fontSize(8).font('Helvetica-Bold').fillColor(primaryColor).text('Terms & Conditions:', 30, footerY);
        doc.fontSize(7).font('Helvetica').fillColor(secondaryColor);
        doc.text('1. This is a computer-generated invoice and does not require a signature.', 30, doc.y + 2);
        doc.text('2. All disputes are subject to Delhi jurisdiction.', 30, doc.y + 1);
        doc.text('3. Goods once sold cannot be returned or exchanged without valid reason.', 30, doc.y + 1);
        doc.text('4. Customer Self Declaration: The goods sold are intended for end user consumption. Not for resale.', 30, doc.y + 1);

        doc.strokeColor(borderColor).lineWidth(0.5).moveTo(30, footerY + 45).lineTo(doc.page.width - 30, footerY + 45).stroke();
        
        doc.fontSize(9).font('Helvetica-Bold').fillColor(primaryColor)
           .text('Thank you for shopping with FEBEUL! | support@febeul.com | www.febeul.com', 30, footerY + 55, { align: 'center', width: doc.page.width - 60 });

    } catch (pdfGenError) {
        console.error("Error during PDF generation:", pdfGenError);
        if (!res.headersSent) {
            res.status(500).json({ success: false, message: 'PDF generation failed' });
        }
    } finally {
        doc.end();
    }
};

export { buildInvoicePDF };
