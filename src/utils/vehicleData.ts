import type { ModCategory } from '../types';

/**
 * Offline make/model suggestions (no paid vehicle database). Users can always type custom values.
 */
export const MAKES_MODELS: Record<string, string[]> = {
  'Maruti Suzuki': ['Alto K10', 'Baleno', 'Brezza', 'Celerio', 'Ciaz', 'Dzire', 'Ertiga', 'Fronx', 'Grand Vitara', 'Ignis', 'Invicto', 'Jimny', 'S-Presso', 'Swift', 'Wagon R', 'XL6'],
  Hyundai: ['Alcazar', 'Aura', 'Creta', 'Creta N Line', 'Exter', 'Grand i10 Nios', 'i20', 'i20 N Line', 'Ioniq 5', 'Kona Electric', 'Tucson', 'Venue', 'Venue N Line', 'Verna'],
  Tata: ['Altroz', 'Curvv', 'Harrier', 'Nexon', 'Nexon EV', 'Punch', 'Safari', 'Tiago', 'Tigor'],
  Mahindra: ['Bolero', 'Scorpio-N', 'Thar', 'XUV 3XO', 'XUV700', 'XUV400', 'BE 6', 'XEV 9e'],
  Kia: ['Carens', 'Carnival', 'EV6', 'Seltos', 'Sonet', 'Syros'],
  Toyota: ['Camry', 'Corolla', 'Fortuner', 'Glanza', 'GR86', 'GR Supra', 'GR Yaris', 'Hilux', 'Innova Hycross', 'Urban Cruiser Hyryder', 'Yaris'],
  Honda: ['Amaze', 'City', 'City e:HEV', 'Civic', 'Civic Type R', 'Elevate', 'Jazz'],
  Volkswagen: ['Golf', 'Golf GTI', 'Golf R', 'Polo', 'Polo GT', 'Taigun', 'Tiguan', 'Virtus'],
  Skoda: ['Kodiaq', 'Kushaq', 'Octavia', 'Octavia RS', 'Slavia', 'Superb'],
  Renault: ['Kiger', 'Kwid', 'Triber', 'Clio', 'Megane RS'],
  Nissan: ['Magnite', 'GT-R', 'Z', 'X-Trail'],
  MG: ['Astor', 'Comet EV', 'Gloster', 'Hector', 'Windsor EV', 'ZS EV'],
  BMW: ['1 Series', '2 Series', '3 Series', '5 Series', 'M2', 'M3', 'M4', 'M5', 'X1', 'X3', 'X5', 'Z4'],
  'Mercedes-Benz': ['A-Class', 'C-Class', 'E-Class', 'S-Class', 'CLA', 'GLA', 'GLC', 'AMG GT', 'C63 AMG'],
  Audi: ['A3', 'A4', 'A6', 'Q3', 'Q5', 'Q7', 'RS3', 'RS5', 'R8', 'S5', 'TT'],
  Porsche: ['718 Cayman', '718 Boxster', '911', 'Cayenne', 'Macan', 'Panamera', 'Taycan'],
  Ford: ['EcoSport', 'Endeavour', 'Fiesta ST', 'Focus RS', 'Focus ST', 'Mustang', 'Ranger'],
  Chevrolet: ['Camaro', 'Corvette', 'Cruze'],
  Subaru: ['BRZ', 'Impreza', 'WRX', 'WRX STI'],
  Mazda: ['Mazda3', 'MX-5', 'CX-5', 'RX-8'],
  Mitsubishi: ['Lancer Evolution', 'Outlander', 'Pajero'],
  Tesla: ['Model 3', 'Model S', 'Model X', 'Model Y'],
  Jeep: ['Compass', 'Meridian', 'Wrangler'],
  Volvo: ['S60', 'XC40', 'XC60', 'XC90'],
  Lexus: ['ES', 'IS', 'LC', 'NX', 'RX'],
  'Royal Enfield': ['Classic 350', 'Continental GT 650', 'Hunter 350', 'Interceptor 650', 'Himalayan'],
};

export const MAKES = Object.keys(MAKES_MODELS).sort();

export const FUEL_TYPES = ['Petrol', 'Diesel', 'CNG', 'Petrol + CNG', 'LPG', 'Hybrid', 'Plug-in hybrid', 'Electric', 'Other'];
export const TRANSMISSIONS = ['5-speed manual', '6-speed manual', 'AMT', 'CVT', 'Torque-converter automatic', 'DCT / DSG', 'Single-speed (EV)', 'Other'];
export const DRIVETRAINS = ['FWD', 'RWD', 'AWD', '4WD'];
export const BODY_TYPES = ['Hatchback', 'Sedan', 'SUV', 'Crossover', 'Coupe', 'Convertible', 'Wagon', 'MPV', 'Pickup', 'Motorcycle', 'Other'];
export const ASPIRATIONS: { value: '' | 'na' | 'turbo' | 'supercharged' | 'twincharged' | 'electric'; label: string }[] = [
  { value: '', label: 'Not set' },
  { value: 'na', label: 'Naturally aspirated' },
  { value: 'turbo', label: 'Turbocharged' },
  { value: 'supercharged', label: 'Supercharged' },
  { value: 'twincharged', label: 'Twin-charged' },
  { value: 'electric', label: 'Electric' },
];

export const MOD_CATEGORIES: { id: ModCategory; label: string; types: string[] }[] = [
  { id: 'engine', label: 'Engine', types: ['ECU remap', 'Stage 1 tune', 'Stage 2 tune', 'Stage 3 tune', 'Turbo upgrade', 'Supercharger', 'Intake upgrade', 'High-flow air filter', 'Exhaust manifold', 'Downpipe', 'Cat-back exhaust', 'Header', 'Intercooler', 'Fuel system upgrade', 'Spark plugs', 'Other'] },
  { id: 'transmission', label: 'Transmission', types: ['Clutch upgrade', 'Gearbox upgrade', 'TCU tune', 'Differential upgrade', 'Other'] },
  { id: 'suspension', label: 'Suspension', types: ['Lowering springs', 'Coilovers', 'Performance dampers', 'Anti-roll bars', 'Strut braces', 'Other'] },
  { id: 'wheels', label: 'Tyres & Wheels', types: ['Wheels', 'Tyres', 'Other'] },
  { id: 'braking', label: 'Braking', types: ['Performance brake pads', 'Brake discs', 'Big brake kit', 'Brake fluid upgrade', 'Other'] },
  { id: 'weight_aero', label: 'Weight & Aero', types: ['Weight reduction', 'Lightweight wheels', 'Aerodynamic modifications', 'Spoiler', 'Body kit', 'Other'] },
];

export const CATEGORY_LABEL: Record<ModCategory, string> = Object.fromEntries(MOD_CATEGORIES.map((c) => [c.id, c.label])) as Record<ModCategory, string>;

/** kW per tonne / hp per tonne when both power and weight are known. */
export function powerToWeight(hp: number | null, kg: number | null): { hpPerTonne: number; kgPerHp: number } | null {
  if (!hp || !kg || hp <= 0 || kg <= 0) return null;
  return { hpPerTonne: hp / (kg / 1000), kgPerHp: kg / hp };
}
