import { DataTypes, Model, type Optional } from "sequelize";
import { sequelize } from "../connection.js";

export type SettingType = "string" | "number" | "boolean" | "json";

export interface SettingAttributes {
  id: number;
  name: string;
  type: SettingType;
  value: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export type SettingCreationAttributes = Optional<SettingAttributes, "id">;

export class Setting
  extends Model<SettingAttributes, SettingCreationAttributes>
  implements SettingAttributes
{
  declare id: number;
  declare name: string;
  declare type: SettingType;
  declare value: string;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

Setting.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    name: {
      type: DataTypes.STRING(128),
      allowNull: false,
      unique: true,
    },
    type: {
      type: DataTypes.ENUM("string", "number", "boolean", "json"),
      allowNull: false,
      defaultValue: "string",
    },
    value: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
  },
  {
    sequelize,
    tableName: "settings",
    timestamps: true,
  },
);
