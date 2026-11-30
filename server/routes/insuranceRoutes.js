import express from "express";
import { insuranceCompanies } from "../constants/insuranceCompanies.js";
import Category from "../models/categoryModel.js";
import { InsuranceCompany, InsuranceRate } from "../models/insuranceModel.js";
import { estimateInsurance, isInsuranceSource, validateInsuranceInput } from "../services/insuranceCalculator.js";

const router = express.Router();
const exactName = { locale: "en", strength: 2 };

async function validCarSelection({ make, model, year, city }) {
  const car = { type: "car", vehicleType: "Car", isActive: true };
  const [makeCategory, yearCategory, cityCategory] = await Promise.all([
    Category.exists({ ...car, subType: "make", name: make }).collation(exactName),
    Category.exists({ type: "car", subType: "year", isActive: true, name: String(year) }),
    Category.exists({ type: "location", subType: "city", isActive: true, name: city }).collation(exactName),
  ]);
  if (!makeCategory || !yearCategory || !cityCategory) return false;
  return !!(await Category.exists({
    ...car, subType: "model", name: model, parentCategory: makeCategory._id,
  }).collation(exactName));
}

async function companyDirectory() {
  const companies = new Map(insuranceCompanies.map((company) => [company.slug, company]));
  for (const company of await InsuranceCompany.find().select("slug name description website products sourceUrl lastVerifiedAt active").lean()) {
    if (!company.active || !isInsuranceSource(company.website) || !isInsuranceSource(company.sourceUrl) ||
        !(Date.parse(company.lastVerifiedAt) <= Date.now())) {
      companies.delete(company.slug);
      continue;
    }
    const { slug, name, description, website, products, sourceUrl, lastVerifiedAt } = company;
    companies.set(slug, { slug, name, description, website, products, sourceUrl, lastVerifiedAt });
  }
  return companies;
}

router.get("/companies", async (_req, res, next) => {
  try {
    res.json({ companies: [...(await companyDirectory()).values()] });
  } catch (error) {
    next(error);
  }
});

router.post("/estimate", async (req, res, next) => {
  const now = new Date();
  const { value, error } = validateInsuranceInput(req.body, now);
  if (error) return res.status(400).json({ message: error });
  try {
    if (!(await validCarSelection(value))) {
      return res.status(400).json({ message: "Choose an available car make, model, year and city from the catalog." });
    }
    const [companies, rates] = await Promise.all([
      companyDirectory(),
      InsuranceRate.find({
        insuranceType: value.insuranceType,
        vehicleCategory: "Car",
        active: true,
        verificationStatus: "verified",
        effectiveAt: { $lte: now },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      }).lean(),
    ]);
    return res.json(estimateInsurance(value, rates, companies, now));
  } catch (error) {
    return next(error);
  }
});

export default router;
