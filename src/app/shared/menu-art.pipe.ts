import { Pipe, PipeTransform } from '@angular/core';

// Visual hints only. Never modify the product, its image URL or its receipt name.
const illustrations: [RegExp, string][] = [
  [/packing|parcel|take.?away|custom item|carry bag/i, 'packing'],
  [/sandwich|toastie/i, 'sandwich'],
  [/burger/i, 'burger'],
  [/pizza/i, 'pizza'],
  [/fries|wedges/i, 'fries'],
  [/ice.?cream|sundae|kulfi/i, 'icecream'],
  [/brownie|cake|muffin|pastry/i, 'cake'],
  [/biscuit|cookies?|bourbon|biscoff|hide and seek|parle|happy happy|marie|oreo|20 20|rusk/i, 'biscuits'],
  [/puffs?|croissant|bun\b/i, 'pastry'],
  [/rice|pulao|biryani/i, 'rice'],
  [/kaalan|kalan|manchurian|pakoda|pakora|bajji|puri|paniyaram|nuggets|gobbi|gobi|chilli|noodles/i, 'dish'],
  [/samosa/i, 'snack'],
  [/filter coffee|kaapi/i, 'filter'],
  [/iced? coffee|cold coffee|iced? latte|frappe/i, 'cold'],
  [/milo|boost|horlicks|cocoa|chocolate (?:milk|shake)|brown milk/i, 'cocoa'],
  [/shake|rose milk|badam milk|lassi|smoothie/i, 'shake'],
  [/\btea\b|chai/i, 'tea'],
  [/coffee|cappuccino|latte|espresso|americano|mocha/i, 'coffee'],
  [/soda|mojito|\bcola\b|sprite|pepsi|fanta|coke/i, 'soda'],
  [/pome?granate|pomogranate|watermelon|berry/i, 'berry'],
  [/juice|lemonade|lime/i, 'juice'],
  [/candy|bubble|gum|mint|orbit|mittai|toffee/i, 'candy'],
  [/chocolate|dairy milk|kit.?kat|snickers|5 star/i, 'chocolate']
];

@Pipe({ name: 'menuArt', standalone: true })
export class MenuArtPipe implements PipeTransform {
  transform(name: string): string | null {
    const match = illustrations.find(([pattern]) => pattern.test(name));
    return match ? 'assets/menu/' + match[1] + '.svg' : null;
  }
}
