import { DataTypes, Model, type Optional } from "sequelize";
import { sequelize } from "../connection.js";

export type UserGroup = "admin" | "standard";

export interface UserAttributes {
  id: number;
  username: string;
  password: string;
  group: UserGroup;
  createdAt?: Date;
  updatedAt?: Date;
}

export type UserCreationAttributes = Optional<UserAttributes, "id">;

export interface SafeUser {
  id: number;
  username: string;
  group: UserGroup;
}

export class User
  extends Model<UserAttributes, UserCreationAttributes>
  implements UserAttributes
{
  declare id: number;
  declare username: string;
  declare password: string;
  declare group: UserGroup;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;

  toSafeObject(): SafeUser {
    return { id: this.id, username: this.username, group: this.group };
  }
}

User.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    username: {
      type: DataTypes.STRING(64),
      allowNull: false,
      unique: true,
    },
    password: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    group: {
      type: DataTypes.ENUM("admin", "standard"),
      allowNull: false,
      defaultValue: "standard",
    },
  },
  {
    sequelize,
    tableName: "users",
    timestamps: true,
  },
);
