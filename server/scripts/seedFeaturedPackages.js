import { readFile } from "node:fs/promises";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import FeaturedPackage from "../models/featuredPackageModel.js";
import User from "../models/userModel.js";
import Car from "../models/carModel.js";
import Category from "../models/categoryModel.js";

const samples = JSON.parse(await readFile(new URL(
  "./featuredPackageSamples.json", import.meta.url,
), "utf8"));

try {
  const packages = samples.map((sample) => new FeaturedPackage(sample));
  await Promise.all(packages.map((pkg) => pkg.validate()));
  await mongoose.connect("mongodb://127.0.0.1:27019/sello_featured_dev?directConnection=true&replicaSet=sello-sandbox", {
    serverSelectionTimeoutMS: 3000,
  });
  const addCategory = async (name, slug, type, subType, parentCategory = null) => {
    const key = { slug, type, subType, parentCategory, vehicleType: type === "car" ? "Car" : null };
    return Category.findOneAndUpdate(key, {
      $setOnInsert: { name, isActive: true },
    }, { upsert: true, new: true, runValidators: true });
  };
  const honda = await addCategory("Honda", "honda", "car", "make");
  for (const model of ["Civic", "City", "Accord"]) {
    await addCategory(model, model.toLowerCase(), "car", "model", honda._id);
  }
  for (const year of ["2020", "2021", "2022"]) {
    await addCategory(year, year, "car", "year");
  }
  const pakistan = await addCategory("Pakistan", "pakistan", "location", "country");
  const punjab = await addCategory("Punjab", "punjab", "location", "state", pakistan._id);
  await addCategory("Lahore", "lahore", "location", "city", punjab._id);
  for (const sample of samples) {
    const existing = await FeaturedPackage.findOne({ name: sample.name }) ||
      await FeaturedPackage.findOne({ name: `Featured for ${sample.durationDays} days` });
    const pkg = existing || new FeaturedPackage();
    pkg.set(sample);
    await pkg.save();
  }
  const email = "featured-sandbox@example.test";
  const password = await bcrypt.hash("SelloSandboxLocal2026!", 10);
  const seller = await User.findOneAndUpdate({ email }, {
    $setOnInsert: { email, name: "Featured Sandbox Seller", password, isEmailVerified: true },
  }, { upsert: true, new: true, runValidators: true });
  await User.updateOne({ email: "featured-admin@example.test" }, {
    $setOnInsert: {
      email: "featured-admin@example.test", name: "Featured Sandbox Admin",
      password, isEmailVerified: true, role: "admin",
    },
  }, { upsert: true, runValidators: true });
  const title = "Sandbox Honda Civic 2022";
  const existing = await Car.findOne({ postedBy: seller._id, title });
  if (!existing) {
    await Car.create({
      postedBy: seller._id, title, vehicleType: "Car", make: "Honda", model: "Civic",
      year: 2022, condition: "Used", price: 6500000, city: "Lahore",
      transmission: "Automatic", contactNumber: "03000000000",
      geoLocation: { type: "Point", coordinates: [74.35, 31.52] },
      isApproved: true, featured: false,
    });
  }
  console.log("Sample Featured packages are available in local sello_featured_dev.");
} catch (error) {
  console.error(`Local Featured package seed failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
