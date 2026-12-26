export const SHOPPING_GUIDES = [
    {
        slug: 'nightwear-size-guide', title: 'How to choose your nightwear size',
        description: 'Measure bust, waist and hips, convert centimetres to inches, and compare body measurements with the size information for each FEBEUL style.',
        sections: [
            { title: 'Take body measurements', paragraphs: ['Use a flexible tape and measure over light clothing. Keep the tape level and comfortably close to your body. Measure the fullest part of your bust, your natural waist and the fullest part of your hips. Write down all three measurements.'] },
            { title: 'Centimetres and inches', paragraphs: ['One inch is exactly 2.54 centimetres. Divide centimetres by 2.54 to get inches; multiply inches by 2.54 to get centimetres. For example, a 90 cm measurement is approximately 35.4 inches. This example is a unit conversion, not a product size recommendation.'] },
            { title: 'Body measurements and garment measurements are different', paragraphs: ['A body measurement describes you. A garment measurement describes the finished item, sometimes measured flat. A flat width is not a body circumference. Check which method the product chart uses before comparing numbers. The space needed for comfort depends on the style, fabric and intended fit.'] },
            { title: 'What does Free Size mean?', paragraphs: ['Free Size is a listing label, not a guarantee that a garment fits everyone. Check the tested body-fit range for the particular style. If the listing does not provide that range, ask support with your bust, waist and hip measurements before ordering. Do not infer fit from a model photograph or another product.'] },
            { title: 'Check the details of your chosen style', paragraphs: ['Review the listed fabric composition, stretch, lining, strap adjustment and included pieces. Details vary by style. If an important feature or measurement is missing, confirm it with support before buying.'] },
        ],
    },
    {
        slug: 'nightwear-gifts', title: 'Satin nightwear gift ideas in India',
        description: 'Compare available FEBEUL nightwear by price, size and listed contents, and check delivery and return terms before choosing a gift.',
        sections: [
            { title: 'Start with the recipient and a budget', paragraphs: ['Choose a style that matches the recipient\'s preferences and check their measurements with permission. Compare the current INR price, available size options and listed included pieces. Product prices below are for the items; checkout confirms delivery charges, gift-wrap charges and any eligible coupon.'] },
            { title: 'Compare satin styles by their actual composition', paragraphs: ['Satin describes a fabric weave or finish; it does not by itself establish a fibre composition. Read the material composition on the individual product page. A robe, camisole set and slip can have different contents and fit requirements even when all are described as satin.'] },
            { title: 'Confirm delivery before a special date', paragraphs: ['Enter the delivery address on the product page or at checkout for the available estimate. An estimate is not a guaranteed delivery date. For a time-sensitive gift, contact support before purchasing. Packaging options and a gift message are available on the Gift Wrap page; confirm any specific privacy or packaging requirement with support.'] },
            { title: 'Read return and exchange exclusions', paragraphs: ['Check the current Return & Refund policy before purchasing. Eligibility, exclusions and request windows can depend on the item and order. Do not assume that every gift or intimate garment can be exchanged. Order details show the options available for the completed purchase.'] },
        ],
    },
];

export const guideFor = slug => SHOPPING_GUIDES.find(guide => guide.slug === slug);
