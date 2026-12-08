const axes = ['length', 'width', 'height'];

function dimensions(row, prefix = '') {
  return axes.map(axis => Number(row[prefix + axis + '_in']));
}

export function productShippingUnit(product) {
  return { size: dimensions(product), weight: Number(product.weight_oz) };
}

export function dateShippingUnits(validatedDate, catalog) {
  const { tier, upgrades } = validatedDate.customization;
  const items = [
    catalog.tiers.find(item => item.id === tier),
    ...upgrades.map(upgrade => catalog.upgrades.find(item => item.id === upgrade.id)),
  ];
  return items.map(item => {
    const pkg = item?.package;
    const unit = {
      size: [pkg?.lengthIn, pkg?.widthIn, pkg?.heightIn],
      weight: pkg?.weightOz,
    };
    if (!validUnit(unit)) throw Error('Packed measurements are missing for ' + (item?.name || 'a selected option') + '.');
    return unit;
  });
}

function validUnit(unit) {
  return [...unit.size, unit.weight].every(value => Number.isFinite(value) && value > 0);
}

export function chooseShippingParcel(units, boxes) {
  if (!units.length || units.some(unit => !validUnit(unit))) return null;
  const productWeight = units.reduce((total, unit) => total + unit.weight, 0);
  const volume = box => box.outside.reduce((a, b) => a * b);
  return boxes.map(box => ({
    inside: dimensions(box),
    outside: dimensions(box, 'outside_'),
    weight: productWeight + Number(box.weight_oz),
  })).filter(box => {
    if (![...box.outside, ...box.inside, box.weight].every(Number.isFinite)) return false;
    const longest = Math.max(...box.outside);
    const lengthPlusGirth = longest + 2 * (box.outside.reduce((a, b) => a + b) - longest);
    return box.outside.every((value, axis) => value >= box.inside[axis] && box.inside[axis] > 0) &&
      box.weight > productWeight && box.weight <= 1120 && lengthPlusGirth <= 130;
  }).sort((a, b) => volume(a) - volume(b) || a.weight - b.weight).find(box => {
    return box.inside.some((capacity, stackAxis) => {
      const footprint = box.inside.filter((_, axis) => axis !== stackAxis).sort((a, b) => a - b);
      const depth = units.reduce((total, unit) => {
        const depths = unit.size.filter((_, axis) => {
          const face = unit.size.filter((_, faceAxis) => faceAxis !== axis).sort((a, b) => a - b);
          return face.every((value, index) => value <= footprint[index]);
        });
        return total + Math.min(...depths);
      }, 0);
      return depth <= capacity + 0.000001;
    });
  }) ?? null;
}
