# Inventory

Inventory of a small shop with one warehouse.

## People

**Employee**:
A person who works at the warehouse and has an account to sign in to the API.
_Avoid_: User, Account, Worker, Staff

**Role**:
The kind of work an Employee does, which decides what the Employee may do. Every Employee has exactly one Role: Administrator or Storekeeper.
_Avoid_: Permission level, group

**Administrator**:
An Employee who manages other Employees in addition to the work of a Storekeeper.
_Avoid_: Admin, Manager, Owner

**Storekeeper**:
An Employee who works with the goods in the warehouse.
_Avoid_: Warehouse worker, Clerk

**Deactivated Employee**:
An Employee who no longer works at the warehouse and may not sign in. The record stays.
_Avoid_: Deleted employee, Blocked employee
